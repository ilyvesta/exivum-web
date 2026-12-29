// Award years and film release years are separate. International jury feature prizes only.
// Sources: La Biennale's Golden Lions archive and Berlinale awards archive.
const parse=(s,award)=>s.trim().split('\n').map(line=>{
 const [awardYear,title,year,...aliases]=line.split('|');
 return {awardYear:+awardYear,title,year:+(year||awardYear),aliases,award};
});
const venice=parse(`
2026|Woman Unknown||Kvinde Ukendt
2025|Father Mother Sister Brother
2024|The Room Next Door
2023|Poor Things
2022|All the Beauty and the Bloodshed
2021|Happening
2020|Nomadland
2019|Joker
2018|Roma
2017|The Shape of Water
2016|The Woman Who Left
2015|From Afar
2014|A Pigeon Sat on a Branch Reflecting on Existence
2013|Sacro GRA
2012|Pieta
2011|Faust
2010|Somewhere
2009|Lebanon
2008|The Wrestler
2007|Lust, Caution
2006|Still Life
2005|Brokeback Mountain
2004|Vera Drake
2003|The Return
2002|The Magdalene Sisters
2001|Monsoon Wedding
2000|The Circle
1999|Not One Less
1998|The Way We Laughed
1997|Fireworks||Hana-bi
1996|Michael Collins
1995|Cyclo
1994|Before the Rain
1994|Vive L'Amour
1993|Short Cuts
1993|Three Colors: Blue|1993|Three Colours: Blue
1992|The Story of Qiu Ju
1991|Close to Eden||Urga
1990|Rosencrantz & Guildenstern Are Dead
1989|A City of Sadness
1988|The Legend of the Holy Drinker
1987|Au Revoir les Enfants
1986|The Green Ray
1985|Vagabond
1984|A Year of the Quiet Sun
1983|First Name: Carmen
1982|The State of Things
1981|Marianne and Juliane||The German Sisters
1980|Atlantic City
1980|Gloria
1968|Artists Under the Big Top: Perplexed
1967|Belle de Jour
1966|The Battle of Algiers
1965|Sandra||Vaghe stelle dell'Orsa
1964|Red Desert
1963|Hands Over the City
1962|Ivan's Childhood
1962|Family Diary
1961|Last Year at Marienbad
1960|The Crossing of the Rhine||Le passage du Rhin
1959|General Della Rovere
1959|The Great War
1958|The Rickshaw Man
1957|Aparajito|1956
1955|Ordet||The Word
1954|Romeo and Juliet
1952|Forbidden Games
1951|Rashomon|1950
1950|Justice Is Done
1949|Manon
`,'Golden Lion');
const berlin=parse(`
2026|Yellow Letters
2025|Dreams (Love Sex)
2024|Dahomey
2023|On the Adamant
2022|Alcarràs
2021|Bad Luck Banging or Loony Porn
2020|There Is No Evil
2019|Synonyms
2018|Touch Me Not
2017|On Body and Soul
2016|Fire at Sea
2015|Taxi||Taxi Tehran
2014|Black Coal, Thin Ice
2013|Child's Pose
2012|Caesar Must Die
2011|A Separation
2010|Honey
2009|The Milk of Sorrow
2008|Elite Squad|2007
2007|Tuya's Marriage|2006
2006|Grbavica
2005|U-Carmen eKhayelitsha
2004|Head-On
2003|In This World|2002
2002|Spirited Away|2001
2002|Bloody Sunday
2001|Intimacy
2000|Magnolia|1999
1999|The Thin Red Line|1998
1998|Central Station
1997|The People vs. Larry Flynt|1996
1996|Sense and Sensibility|1995
1995|The Bait
1994|In the Name of the Father|1993
1993|Woman Sesame Oil Maker
1993|The Wedding Banquet
1992|Grand Canyon|1991
1991|The House of Smiles
1990|Music Box|1989
1990|Larks on a String|1969
1989|Rain Man|1988
1988|Red Sorghum|1987
1987|The Theme
1986|Stammheim
1985|Wetherby
1985|The Woman and the Stranger
1984|Love Streams
1983|Ascendancy
1983|The Beehive||La colmena
1982|Veronika Voss
1981|Deprisa, deprisa||Hurry, Hurry
1980|Heartland|1979
1980|Palermo or Wolfsburg
1979|David
1978|What Max Said
1978|The Trout||Las truchas
1977|The Ascent
1976|Buffalo Bill and the Indians, or Sitting Bull's History Lesson
1975|Adoption
1974|The Apprenticeship of Duddy Kravitz
1973|Distant Thunder
1972|The Canterbury Tales
1971|The Garden of the Finzi-Continis|1970
1969|Early Works
1968|Who Saw Him Die?
1967|Le Départ
1966|Cul-de-sac
1965|Alphaville
1964|Dry Summer|1963
1963|Bushido, Samurai Saga
1963|To Bed or Not to Bed
1962|A Kind of Loving
1961|La Notte
1960|El Lazarillo de Tormes|1959
1959|The Cousins||Les Cousins
1958|Wild Strawberries|1957
1957|12 Angry Men
1956|Invitation to the Dance
`,'Golden Bear');
export const festivalCollections={
 venice:{title:'Venice Golden Lion winners',description:'Feature film winners, 1949–2026.',source:'https://www.labiennale.org/en/cinema/history',entries:venice},
 berlin:{title:'Berlin Golden Bear winners',description:'International jury feature film winners, 1956–2026.',source:'https://www.berlinale.de/en/archive/awards-juries/awards.html',entries:berlin}
};
