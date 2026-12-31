// Exact reviewed identities only. Sources stay available via existing links.
// The target must still exist under its audited title/year with >=10 files.
import rules from './catalogue-suppression.json' with {type:'json'};
const quote=s=>"'"+String(s).replace(/'/g,"''")+"'";
const ids=new Set(rules.map(r=>r.source));
if(ids.size!==rules.length||rules.some(r=>!/^[a-f0-9]{10}$/.test(r.source)||!/^[a-f0-9]{10}$/.test(r.target)||ids.has(r.target)||!Number.isInteger(r.target_year)||(r.year!==null&&!Number.isInteger(r.year))))throw Error('Invalid reviewed exclusions');
const clauses=rules.map(r=>({id:'movie:'+r.source,title:quote(r.title.trim()),year:r.year??'NULL',target:quote('movie:'+r.target),targetTitle:quote(r.target_title.trim()),targetYear:r.target_year}));
export function reviewedVisibleSQL(alias=''){
 if(alias!==''&&alias!=='t.')throw Error('Invalid title alias');
 const cases=clauses.map(r=>`WHEN ${quote(r.id)} THEN (${alias}title=${r.title} AND ${alias}year IS ${r.year} AND EXISTS (SELECT 1 FROM titles canon WHERE canon.id=${r.target} AND canon.title=${r.targetTitle} AND canon.year=${r.targetYear} AND canon.count>=10))`);
 return `(${alias}override=1 OR NOT (CASE ${alias}id ${cases.join(' ')} ELSE 0 END))`;
}
