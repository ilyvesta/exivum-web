// Exact reviewed identities only. Sources stay available via existing links.
// The target must still exist under its audited title/year with >=10 files.
import rules from './catalogue-suppression.json' with {type:'json'};
const quote=s=>"'"+String(s).replace(/'/g,"''")+"'";
const ids=new Set(rules.map(r=>r.source));
if(ids.size!==rules.length||rules.some(r=>!/^[a-f0-9]{10}$/.test(r.source)||!/^[a-f0-9]{10}$/.test(r.target)||ids.has(r.target)||!Number.isInteger(r.target_year)||(r.year!==null&&!Number.isInteger(r.year))||(!Number.isInteger(r.max_source_files)||r.max_source_files<1)))throw Error('Invalid reviewed exclusions');
const clauses=rules.map(r=>({id:'movie:'+r.source,title:quote(r.title.trim()),year:r.year??'NULL',target:quote('movie:'+r.target),targetTitle:quote(r.target_title.trim()),targetYear:r.target_year,maxSourceFiles:r.max_source_files}));
const stillReviewed=(r,alias)=>`(${alias}title=${r.title} AND ${alias}year IS ${r.year}${r.maxSourceFiles!==undefined?` AND ${alias}count<=${r.maxSourceFiles}`:""} AND EXISTS (SELECT 1 FROM titles canon WHERE canon.id=${r.target} AND canon.title=${r.targetTitle} AND canon.year=${r.targetYear} AND canon.count>=10))`;
export function reviewedVisibleSQL(alias='',ignoreGrowth=false){
 if(alias!==''&&alias!=='t.')throw Error('Invalid title alias');
 // Capture the outer row in a derived table before looking up the canonical
 // identity. The compact tuple manifest avoids repeating SQL predicates for
 // hundreds of IDs and keeps future growth well below the old statement size.
 const cases=ruleCases();
 return `(${alias}override=1 OR NOT EXISTS (SELECT 1 FROM (SELECT ${alias}title AS source_title,${alias}year AS source_year,${alias}count AS source_count,CASE ${alias}id ${cases} ELSE NULL END AS rule) r WHERE r.source_title=json_extract(r.rule,'$[1]') AND r.source_year IS json_extract(r.rule,'$[2]')${ignoreGrowth?'':" AND r.source_count<=json_extract(r.rule,'$[5]')"} AND EXISTS (SELECT 1 FROM titles canon WHERE canon.id=json_extract(r.rule,'$[0]') AND canon.title=json_extract(r.rule,'$[3]') AND canon.year=json_extract(r.rule,'$[4]') AND canon.count>=10)))`;
}
// A single-row metadata write already has a bound source ID. Avoid attaching
// the whole manifest to the common write path, and re-evaluate the exact
// review without relaxing it merely because files were added.
const ruleCases=()=>rules.map(r=>`WHEN ${quote('movie:'+r.source)} THEN ${quote(JSON.stringify(['movie:'+r.target,r.title.trim(),r.year,r.target_title.trim(),r.target_year,r.max_source_files]))}`).join(' ');
const clauseById=new Map(clauses.map(r=>[r.id,r]));
export function reviewedWriteGuardSQL(id){
 const r=clauseById.get(id);
 return r?`(override=1 OR NOT ${stillReviewed({...r,maxSourceFiles:undefined},'')})`:'1';
}
// Resolve reviewed FTS hits to their canonical entry before ordering or pagination.
// Read only: exact source title/year, override and live target guard are unchanged.
// When a rule no longer applies, the original hit is used instead.
export function reviewedSearchIdsSQL(){
 // Compact per-hit tuples keep the growing review manifest below statement
 // size limits without a cross join or an additional query per search result.
 const cases=ruleCases();
 return `WITH hits AS MATERIALIZED (SELECT id,title,year,count,override,CASE id ${cases} ELSE NULL END rule FROM titles INDEXED BY sqlite_autoindex_titles_1 WHERE id IN (SELECT id FROM title_search WHERE title_search MATCH ? ORDER BY rank LIMIT 2000)) SELECT CASE WHEN s.override=0 AND s.title=json_extract(s.rule,'$[1]') AND s.year IS json_extract(s.rule,'$[2]') AND (json_extract(s.rule,'$[5]') IS NULL OR s.count<=json_extract(s.rule,'$[5]')) AND canon.id IS NOT NULL THEN canon.id ELSE s.id END FROM hits s LEFT JOIN titles canon ON canon.id=json_extract(s.rule,'$[0]') AND canon.title=json_extract(s.rule,'$[3]') AND canon.year=json_extract(s.rule,'$[4]') AND canon.count>=10`;
}
