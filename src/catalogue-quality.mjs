import {reviewedVisibleSQL} from './catalogue-suppression.mjs';
import nonfilm from './catalogue-nonfilm.json' with {type:'json'};
import archiveFragments from './catalogue-archive-fragments.json' with {type:'json'};
import retiredIdentities from './catalogue-retired-identities.json' with {type:'json'};
const sqlQuote=s=>"'"+String(s).replaceAll("'","''")+"'";
// Repaired archive volume identities are not independent film titles. Keep
// their exact observed source count as the visibility ceiling; do not delete
// rows or guess an undated archive's film year. Enrichment remains held on growth.
// The retired alias addendum contains only IDs absent from both Mongo
// identity and file collections. Existing canonical redirects remain in place.
const excludedIdentities=[...nonfilm,...archiveFragments,...retiredIdentities];
if(new Set(excludedIdentities.map(r=>r.source)).size!==excludedIdentities.length||[...archiveFragments,...retiredIdentities].some(r=>!/^[a-f0-9]{10}$/.test(r.source)||!/^[a-f0-9]{10}$/.test(r.target)||r.source===r.target||(r.year!==null&&!Number.isInteger(r.year))||!Number.isInteger(r.max_source_files)||r.max_source_files<1))throw Error('Invalid retired identity exclusions');
const nonfilmCases=excludedIdentities.map(r=>"WHEN "+sqlQuote('movie:'+r.source)+" THEN "+sqlQuote(JSON.stringify([r.title,r.year,r.max_source_files]))).join(' ');
export function reviewedNonfilmSQL(alias='',ignoreGrowth=false){
 if(alias!==''&&alias!=='t.')throw Error('Invalid title alias');
 return `(${alias}override=0 AND EXISTS (SELECT 1 FROM (SELECT ${alias}title AS src_title,${alias}year AS src_year,${alias}count AS src_count,CASE ${alias}id ${nonfilmCases} ELSE NULL END rule) a WHERE a.src_title=json_extract(a.rule,'$[0]') AND a.src_year IS json_extract(a.rule,'$[1]')${ignoreGrowth?'':" AND a.src_count<=json_extract(a.rule,'$[2]')"}))`;
}
// Read-only discovery guard. These are review indicators, never proof of a
// duplicate or authority to edit/delete a catalogue record. Search and direct
// links remain intact. Explicit administrator overrides may bypass the guard.
const prefixes=[
 'i m d b ','r a r b g ','rarbg ','mj linkz ','mc 4u ','mallu movies ',
 'fbm new ','fbm x265 ','cc links ','cc new ','ck moviez ','tamilrockers ',
 'team hdt ','movie bazar ','gx movies ','omkv movies ','hezz movies ',
 'ott tamil ','cin beacon ','cine beacon ','film corner tg ','mohlk mg | ','cinema beacon ','cb links ','cb ','moviezmedia ',
 'mw linkz ','movies2 ','new new ','mature mm ','kichcha creations ',
 'movie collectionx ','jesseverse ','gd cs ','movie matrix ','cinema villa ','channel @','tg @','telegram @','@'
];
// Explicit uploader handles corroborated by the source filenames on 26 Dec.
// Stored names no longer contain the @ marker, so only review/unmatched movie
// identities are hidden by these new indicators. Preserve verified exceptions.
const observedMoviePrefixes=[
 'moviezzclub ', 'ml ', 'tm lmo ', 'cinematic world ', 'mc media ',
 'horror box ', 'rarefilms ', 'pm linkz ', 'tamildubbed ', 'dvdd world ',
 'moviez time ', 'sf links ', 'cinemaathattakam chanel ', 'a2z moviez ',
 'movies trigger ', 'mallu rockers ', 'bb movie ', 'sinhala movies ',
 'cinemabucket ', 'pm mallu ', 'acf movies ',
 'hn ', 'mc paradiso ', 'www tamilmv ', 'www 1tamilmv ', 'www tamilblasters ', 'www tamilrockers ', 'www 4movierulz ', '© '
];
// Confirmed mixed uploader identity, not a valid film. Hold only the exact
// observed identity; a corrected title/year or explicit override restores it.
export function knownMisidentifiedSQL(alias=''){
 if(alias!==''&&alias!=='t.')throw Error('Invalid title alias');
 return `(${alias}override=0 AND ${alias}id='movie:0f5fcacb2d' AND ${alias}title='Mj' AND ${alias}year=2013)`;
}
export function suspiciousTitleSQL(alias='',ignoreReviewedGrowth=false,includeReviewed=true){
 if(alias!==''&&alias!=='t.')throw Error('Invalid title alias');
 const title=`lower(trim(${alias}title))`,year=`${alias}year`;
 const like=s=>`${title} LIKE '${s}%'`;
 return `(${alias}override=0 AND (${[
   knownMisidentifiedSQL(alias),
   ...(includeReviewed?[reviewedNonfilmSQL(alias,ignoreReviewedGrowth)]:[]),
   ...prefixes.map(like),
   `(${alias}kind='movie' AND ${alias}status IN ('pending','review') AND (${[
     ...observedMoviePrefixes.map(like),
     `${title} GLOB '*[12][0-9][0-9][0-9]-bluray*'`,
     `${title} LIKE '%[bdrip %'`
   ].join(' OR ')}))`,
   ...['1080p','720p','2160p','480p',' x264',' x265'].map(s=>`${title} LIKE '%${s}%'`),
   `${title} GLOB '*s[0-9][0-9]e[0-9][0-9]*'`,
   `${title} GLOB '* season [0-9]* episode [0-9]*'`,
   `${title} GLOB '* ([12][0-9][0-9][0-9]'`,
   `${title}='12 12 12 12 12 12'`,
   `(${title}='mst3k' AND ${year}<1988)`,
   `(length(${title})>=24 AND ${title} NOT GLOB '*[^0-9a-f]*')`,
   `(length(${title})>=9 AND ${title} NOT GLOB '*[^0-9]*')`,
   `(${year} IS NOT NULL AND (${year}<1870 OR ${year}>CAST(strftime('%Y','now') AS INTEGER)+8))`
 ].join(' OR ')}))`;
}
export const discoverableSQL=(alias='')=>`NOT ${suspiciousTitleSQL(alias)} AND ${reviewedVisibleSQL(alias)}`;

// A source that gained files may be visible for review, but its known malformed
// title should not consume automated provider enrichment while the canonical target exists.
export const enrichableSQL=(alias='')=>`NOT ${suspiciousTitleSQL(alias,true)} AND ${reviewedVisibleSQL(alias,true)}`;
