// Editorial movement primers and factual results of the 2022 BFI critics' ballot.
// The selections for the movements are Exivum's own, not official rankings.
// Use common theatrical release years for identity checks (some BFI records use
// production years). Alternate titles are explicit, never fuzzy/year substitutions.
const parse=(s,ranked=false)=>s.trim().split('\n').map(line=>{
 const [a,b,c,...rest]=line.split('|');
 return ranked?{rank:+a,year:+b,title:c,aliases:rest}:{year:+a,title:b,aliases:[c,...rest].filter(Boolean)};
});
const french=parse(`
1955|La Pointe Courte
1958|Le Beau Serge|Handsome Serge
1959|The 400 Blows|Les Quatre Cents Coups
1959|Hiroshima Mon Amour
1959|The Cousins|Les Cousins
1960|Breathless|À bout de souffle
1960|Shoot the Piano Player|Tirez sur le pianiste
1960|The Good Girls|Les Bonnes Femmes
1961|A Woman Is a Woman|Une femme est une femme
1961|Paris Belongs to Us|Paris nous appartient
1961|Last Year at Marienbad|L'année dernière à Marienbad
1961|Lola
1962|Cléo from 5 to 7|Cléo de 5 à 7|Cleo from 5 to 7
1962|Jules and Jim|Jules et Jim
1962|Vivre sa vie|My Life to Live
1962|The Sign of Leo|Le Signe du Lion
1963|Contempt|Le Mépris
1963|Bay of Angels|La Baie des Anges
1963|Le Petit Soldat|The Little Soldier
1964|Band of Outsiders|Bande à part
1964|The Soft Skin|La Peau douce
1965|Pierrot le Fou
1965|Alphaville
1965|Le Bonheur|Happiness
1966|Masculin Féminin
1966|The War Is Over|La guerre est finie
1967|Weekend|Week End
1967|Two or Three Things I Know About Her|Deux ou trois choses que je sais d'elle
1967|La Chinoise
1968|Stolen Kisses|Baisers volés
1969|My Night at Maud's|Ma nuit chez Maud
`);
const italian=parse(`
1943|Ossessione|Obsession
1945|Rome, Open City|Rome Open City|Roma città aperta
1946|Shoeshine|Sciuscià
1946|Paisan|Paisà
1948|Bicycle Thieves|Ladri di biciclette|The Bicycle Thief
1948|Germany Year Zero|Germania anno zero
1948|La Terra Trema|The Earth Trembles
1949|Bitter Rice|Riso amaro
1950|Stromboli|Stromboli terra di Dio
1950|The Flowers of St. Francis|Francesco, giullare di Dio
1951|Miracle in Milan|Miracolo a Milano
1951|Bellissima
1952|Umberto D.
1952|Europe '51|Europa '51
1953|I Vitelloni
1954|Journey to Italy|Viaggio in Italia|Voyage to Italy
1954|La Strada
1956|Il Tetto|The Roof
1960|Rocco and His Brothers|Rocco e i suoi fratelli
`);
const hollywood=parse(`
1967|Bonnie and Clyde
1967|The Graduate
1967|Point Blank
1967|In the Heat of the Night
1969|Easy Rider
1969|Midnight Cowboy
1969|The Wild Bunch
1970|Five Easy Pieces
1970|M*A*S*H|MASH
1970|Wanda
1971|The Last Picture Show
1971|The French Connection
1971|McCabe & Mrs. Miller|McCabe and Mrs. Miller
1971|Klute
1972|The Godfather
1972|Deliverance
1973|Mean Streets
1973|The Long Goodbye
1973|Badlands
1973|The Last Detail
1974|The Conversation
1974|Chinatown
1974|The Godfather Part II|The Godfather Part 2
1974|A Woman Under the Influence
1975|Nashville
1975|One Flew Over the Cuckoo's Nest
1975|Jaws
1975|Dog Day Afternoon
1976|Taxi Driver
1976|Network
1976|All the President's Men
1977|Annie Hall
1977|Close Encounters of the Third Kind
1978|The Deer Hunter
1979|Apocalypse Now
1980|Raging Bull
`);
const sight=parse(`
1|1975|Jeanne Dielman, 23 quai du Commerce, 1080 Bruxelles
2|1958|Vertigo
3|1941|Citizen Kane
4|1953|Tokyo Story|Tōkyō monogatari
5|2000|In the Mood for Love|Fa yeung nin wa
6|1968|2001: A Space Odyssey
7|1999|Beau Travail
8|2001|Mulholland Drive|Mulholland Dr.
9|1929|Man with a Movie Camera
10|1952|Singin' in the Rain
11|1927|Sunrise: A Song of Two Humans|Sunrise
12|1972|The Godfather
13|1939|The Rules of the Game|La Règle du jeu
14|1962|Cléo from 5 to 7|Cléo de 5 à 7
15|1956|The Searchers
16|1943|Meshes of the Afternoon
17|1990|Close-Up|Nema-ye Nazdik
18|1966|Persona
19|1979|Apocalypse Now
20|1954|Seven Samurai|Shichinin no samurai
21|1928|The Passion of Joan of Arc|La Passion de Jeanne d'Arc
21|1949|Late Spring|Banshun
23|1967|PlayTime
24|1989|Do the Right Thing
25|1966|Au Hasard Balthazar
25|1955|The Night of the Hunter
27|1985|Shoah
28|1966|Daisies|Sedmikrásky
29|1976|Taxi Driver
30|2019|Portrait of a Lady on Fire|Portrait de la jeune fille en feu
31|1975|Mirror|Zerkalo
31|1960|Psycho
31|1963|8½|8 1/2|Eight and a Half
34|1934|L'Atalante
35|1955|Pather Panchali
36|1931|City Lights
36|1931|M
38|1959|Some Like It Hot
38|1960|Breathless|À bout de souffle
38|1954|Rear Window
41|1948|Bicycle Thieves|Ladri di biciclette|The Bicycle Thief
41|1950|Rashomon
43|1977|Killer of Sheep
43|1979|Stalker
45|1966|The Battle of Algiers|La battaglia di Algeri
45|1959|North by Northwest
45|1975|Barry Lyndon
48|1970|Wanda
48|1955|Ordet|The Word
50|1959|The 400 Blows|Les Quatre Cents Coups
50|1993|The Piano
52|1974|Ali: Fear Eats the Soul|Fear Eats the Soul|Angst essen Seele auf
52|1977|News from Home
54|1982|Blade Runner
54|1925|Battleship Potemkin
54|1963|Contempt|Le Mépris
54|1924|Sherlock Jr.
54|1960|The Apartment
59|1983|Sans Soleil|Sunless
60|2016|Moonlight
60|1960|La Dolce Vita
60|1991|Daughters of the Dust
63|1942|Casablanca
63|1990|Goodfellas
63|1949|The Third Man
66|1973|Touki Bouki
67|2000|The Gleaners and I|Les glaneurs et la glaneuse
67|1962|La Jetée|The Jetty
67|1966|Andrei Rublev
67|1927|Metropolis
67|1948|The Red Shoes
72|1988|My Neighbor Totoro|My Neighbour Totoro
72|1954|Journey to Italy|Viaggio in Italia|Voyage to Italy
72|1960|L'Avventura
75|1959|Imitation of Life
75|1954|Sansho the Bailiff|Sanshō dayū
75|2001|Spirited Away
78|1994|Sátántangó
78|1991|A Brighter Summer Day
78|1974|Céline and Julie Go Boating|Céline et Julie vont en bateau
78|1950|Sunset Boulevard|Sunset Blvd.
78|1936|Modern Times
78|1946|A Matter of Life and Death|Stairway to Heaven
78|1988|Histoire(s) du cinéma
85|1965|Pierrot le Fou
85|1973|The Spirit of the Beehive|El espíritu de la colmena
85|1986|Blue Velvet
88|1994|Chungking Express
88|1980|The Shining
90|1953|The Earrings of Madame de...|Madame de...
90|1963|The Leopard|Il Gattopardo
90|1953|Ugetsu|Ugetsu Monogatari
90|2000|Yi Yi|A One and a Two
90|2019|Parasite
95|2017|Get Out
95|2004|Tropical Malady
95|1966|Black Girl|La Noire de...
95|1926|The General
95|1956|A Man Escaped|Un condamné à mort s'est échappé
95|1968|Once Upon a Time in the West
`,true);
const japanese=parse(`
1956|Crazed Fruit
1960|Cruel Story of Youth
1960|Night and Fog in Japan
1960|The Sun's Burial
1961|Pigs and Battleships
1962|Pitfall|The Pitfall
1963|The Insect Woman
1964|Woman in the Dunes|Woman of the Dunes
1964|Pale Flower
1965|Pleasures of the Flesh
1966|The Face of Another
1966|Violence at Noon
1966|The Pornographers
1967|Japanese Summer: Double Suicide
1968|Death by Hanging
1968|Profound Desires of the Gods
1969|Funeral Parade of Roses
1969|Eros + Massacre
1969|Double Suicide
1970|Heroic Purgatory
1970|The Man Who Left His Will on Film
1971|Throw Away Your Books, Rally in the Streets
1971|The Ceremony
`);
const german=parse(`
1920|The Cabinet of Dr. Caligari|The Cabinet of Doctor Caligari
1920|The Golem: How He Came into the World|The Golem
1920|Genuine
1921|Destiny|Der müde Tod
1921|The Haunted Castle
1922|Nosferatu|Nosferatu: A Symphony of Horror
1922|Dr. Mabuse the Gambler|Dr. Mabuse, the Gambler
1923|Warning Shadows|Schatten
1924|The Hands of Orlac|Orlacs Hände
1924|Waxworks|Das Wachsfigurenkabinett
1924|The Last Laugh|Der letzte Mann
1924|Die Nibelungen: Siegfried|Siegfried
1924|Die Nibelungen: Kriemhild's Revenge|Kriemhild's Revenge
1926|Faust|Faust: A German Folk Legend
1927|Metropolis
1931|M
`);
const hongkong=parse(`
1976|Jumping Ash
1979|The Butterfly Murders
1979|The Secret
1979|Cops and Robbers
1980|The Sword
1980|Dangerous Encounters of the First Kind
1980|The Spooky Bunch
1981|Father and Son
1981|Love Massacre
1981|The Story of Woo Viet
1982|Boat People
1982|Nomad
1983|Zu: Warriors from the Magic Mountain
1983|Ah Ying
1984|Homecoming
1984|Shanghai Blues
1985|The Illegal Immigrant
1986|A Better Tomorrow
1987|An Autumn's Tale
1987|Final Victory
1988|As Tears Go By
1989|My Heart Is That Eternal Rose
1990|Days of Being Wild
1994|Chungking Express
`);
export const cinemaCollections={
 'french-new-wave':{title:'French New Wave',description:'A new generation of French directors reinvented cinema with restless cameras, personal stories and playful editing.',period:'1955–1969',entries:french,cover:[5,2,12]},
 'italian-neorealism':{title:'Italian Neorealism',description:'From wartime streets to postwar hardship, filmmakers turned their cameras toward everyday lives.',period:'1943–1960',entries:italian,cover:[4,1,12]},
 'new-hollywood':{title:'New Hollywood',description:'American filmmakers broke with studio conventions, exploring antiheroes, moral ambiguity and a changing society.',period:'1967–1980',entries:hollywood,cover:[28,14,20]},
 'japanese-new-wave':{title:'Japanese New Wave',description:'Radical filmmakers challenged social conventions and reinvented cinematic form.',period:'1956–1971',entries:japanese,cover:[7,16,14]},
 'german-expressionism':{title:'German Expressionism',description:'Shadow, distorted sets and psychological unease shaped a visual language that still resonates today.',period:'1920–1931',entries:german,cover:[0,5,14]},
 'hong-kong-new-wave':{title:'Hong Kong New Wave',description:'A generation of inventive filmmakers transformed Hong Kong cinema, with later echoes in the second wave.',period:'1976–1994',entries:hongkong,cover:[10,12,23]},
 'sight-and-sound':{title:'Sight & Sound Top 100',description:'The results of the 2022 international critics’ poll, including shared ranks.',period:'2022 critics’ poll',source:'https://www.bfi.org.uk/sight-and-sound/greatest-films-all-time',entries:sight,cover:[0,1,4]}
};

// Editorial selections are independent of catalogue ingestion order.
const editorial=(title,description,rows)=>({title,description,period:'',entries:parse(rows),cover:[0]});
Object.assign(cinemaCollections,{
 'iranian-new-wave':editorial('Iranian New Wave','The formative movement that reshaped Iranian filmmaking.',`
1969|The Cow|Gaav
1965|Brick and Mirror|Khesht va Ayeneh
1969|Qeysar|Gheysar
1971|The Postman|Postchi
1972|The Downpour|Ragbar
1973|A Simple Event|Yek Ettefagh-e Sadeh
1974|The Traveler|Mossafer
1974|Still Life|Tabiat-e Bijan
1976|The Chess Game of the Wind|Chess of the Wind
1977|The Report|Gozaresh
`),
 'essential-iranian-cinema':editorial('Essential Iranian cinema','A journey through Iranian cinema across generations.',`
1990|Close-Up|Close Up
1997|Taste of Cherry
1987|Where Is the Friend’s House?|Where Is My Friend’s House?
1994|Through the Olive Trees
1999|The Wind Will Carry Us
1995|The White Balloon
1997|Children of Heaven
2000|The Circle
2006|Offside
2009|About Elly
2011|A Separation
2016|The Salesman
2018|3 Faces
2022|No Bears
`),
 'essential-hong-kong-cinema':editorial('Essential Hong Kong cinema','Crime, romance, martial arts and the extraordinary range of Hong Kong filmmaking.',`
2000|In the Mood for Love
1994|Chungking Express
1989|The Killer
1986|A Better Tomorrow
1992|Hard Boiled
2002|Infernal Affairs
1987|A Chinese Ghost Story
1995|Fallen Angels
1997|Happy Together
1991|Once Upon a Time in China
1985|Police Story
1999|The Mission
2004|Kung Fu Hustle
2004|2046
2005|Election
`),
 'essential-korean-cinema':editorial('Essential Korean cinema','Landmark contemporary and classic Korean films.',`
2003|Memories of Murder
2019|Parasite
2003|Oldboy|Old Boy
2016|The Handmaiden
2018|Burning
2009|Mother
2007|Secret Sunshine
2010|Poetry
2000|Joint Security Area
2005|A Bittersweet Life
2016|The Wailing
2008|The Chaser
1960|The Housemaid
2002|Oasis
2022|Decision to Leave
`),
 'essential-japanese-cinema':editorial('Essential Japanese cinema','Explore the breadth of Japanese film, from classical masters to contemporary auteurs.',`
1953|Tokyo Story
1954|Seven Samurai
1950|Rashomon
1952|Ikiru
1953|Ugetsu|Ugetsu Monogatari
1962|Harakiri|Seppuku
1964|Woman in the Dunes
1959|Floating Weeds
1963|High and Low
1985|Ran
1997|Cure
2001|Spirited Away
2008|Still Walking
2018|Shoplifters
2021|Drive My Car
`),
 'essential-taiwanese-cinema':editorial('Essential Taiwanese cinema','Generations of Taiwanese filmmakers observing history, family and urban life.',`
1991|A Brighter Summer Day
2000|Yi Yi
1989|A City of Sadness
1985|A Time to Live, a Time to Die|The Time to Live and the Time to Die
1986|Dust in the Wind
1994|Vive L’Amour|Vive L'amour
1992|Rebels of the Neon God
1994|Eat Drink Man Woman
1998|The Hole
2001|Millennium Mambo
2003|Goodbye, Dragon Inn
2015|The Assassin
`),
 'romantic-dramas':editorial('Intelligent romantic dramas','Love stories with emotional complexity, ambiguity and a distinctive cinematic voice.',`
1995|Before Sunrise
2004|Before Sunset
2013|Before Midnight
2000|In the Mood for Love
1994|Three Colors: Red|Three Colours: Red
1993|The Age of Innocence
2019|Portrait of a Lady on Fire
1987|Wings of Desire
2004|Eternal Sunshine of the Spotless Mind
2013|Her
2015|Carol
2017|Phantom Thread
2022|Decision to Leave
1945|Brief Encounter
1964|The Umbrellas of Cherbourg
`),
 'cinema-of-longing':editorial('Cinema of longing','Distance, memory, missed connections and the things left unsaid.',`
1984|Paris, Texas
1991|The Double Life of Véronique
2000|In the Mood for Love
2003|Lost in Translation
1995|The Bridges of Madison County
1960|L’Avventura|L'Avventura
1961|La Notte
1987|Wings of Desire
1997|Happy Together
2004|2046
1975|Mirror|The Mirror
2011|The Tree of Life
2019|Portrait of a Lady on Fire
`),
 'psychological-thrillers':editorial('Psychological thrillers','Films that turn perception, identity and uncertainty into suspense.',`
1958|Vertigo
1960|Psycho
1966|Persona
1974|The Conversation
1976|Taxi Driver
1991|The Silence of the Lambs
1997|Cure
1997|Perfect Blue
2001|Mulholland Drive
2000|Memento
2010|Black Swan
2014|Gone Girl
2016|The Handmaiden
2018|Burning
`),
 'coming-of-age':editorial('Coming of age','Distinctive stories of youth, discovery and growing up.',`
1959|The 400 Blows
1973|American Graffiti
1986|Stand by Me
1991|A Brighter Summer Day
1995|Whisper of the Heart
2000|Almost Famous
2001|Y Tu Mamá También
2008|Let the Right One In
2014|Boyhood
2016|Moonlight
2017|Lady Bird
2018|Eighth Grade
2019|Little Women
`),
 'women-directors':editorial('Women behind the camera','A selection of distinctive films directed by women.',`
1962|Cléo from 5 to 7|Cleo from 5 to 7
1975|Jeanne Dielman, 23 quai du Commerce, 1080 Bruxelles
1993|The Piano
1999|Beau Travail
2000|The Gleaners and I
2003|Lost in Translation
2008|Wendy and Lucy
2009|Fish Tank
2011|We Need to Talk About Kevin
2016|Toni Erdmann
2017|Lady Bird
2019|Portrait of a Lady on Fire
2019|The Farewell
2020|Nomadland
`)
});
