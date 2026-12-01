// Trivia Sprint's question bank. Every question here is original to this piece.
// Format: { c: category key, q: question, a: [correct, wrong, wrong, wrong] }.
// The correct answer is always first here; the game shuffles the order on screen.

export const CATEGORIES = {
  science:   { name: 'Science',      emoji: '🔬', color: '#4dd8ff' },
  food:      { name: 'Food',         emoji: '🍕', color: '#ff8a3d' },
  geography: { name: 'Geography',    emoji: '🌍', color: '#3ddc84' },
  pop:       { name: 'Pop Culture',  emoji: '🎬', color: '#ff5fa8' },
  animals:   { name: 'Animals',      emoji: '🐾', color: '#ffd23f' },
  weird:     { name: 'Weird Facts',  emoji: '🌀', color: '#b98bff' },
  internet:  { name: 'The Internet', emoji: '💾', color: '#3ee6c8' },
};

export const BANK = [
  // ---- science ----
  { c: 'science', q: 'Which gas do plants take in from the air to make their food?', a: ['Carbon dioxide', 'Oxygen', 'Nitrogen', 'Helium'] },
  { c: 'science', q: 'What is the chemical symbol for gold?', a: ['Au', 'Ag', 'Gd', 'Go'] },
  { c: 'science', q: 'How many bones are in a typical adult human body?', a: ['206', '186', '226', '250'] },
  { c: 'science', q: 'Which planet is famous for its Great Red Spot, a storm bigger than Earth?', a: ['Jupiter', 'Mars', 'Saturn', 'Neptune'] },
  { c: 'science', q: 'What is the hardest natural material?', a: ['Diamond', 'Quartz', 'Granite', 'Iron'] },
  { c: 'science', q: 'Roughly how long does sunlight take to reach Earth?', a: ['8 minutes', '8 seconds', '8 hours', '8 days'] },
  { c: 'science', q: 'Which part of a cell is nicknamed its "powerhouse"?', a: ['Mitochondria', 'Nucleus', 'Ribosome', 'Cell wall'] },
  { c: 'science', q: 'At sea level, water boils at what temperature in Fahrenheit?', a: ['212°F', '100°F', '180°F', '250°F'] },
  { c: 'science', q: 'Which planet is closest to the Sun?', a: ['Mercury', 'Venus', 'Mars', 'Earth'] },
  { c: 'science', q: 'Which element has the atomic number 1?', a: ['Hydrogen', 'Helium', 'Oxygen', 'Carbon'] },
  { c: 'science', q: 'What keeps the Moon in orbit around Earth?', a: ['Gravity', 'Magnetism', 'Solar wind', 'Static electricity'] },
  { c: 'science', q: 'Which blood type is known as the universal donor for red blood cells?', a: ['O negative', 'AB positive', 'A negative', 'B positive'] },

  // ---- food ----
  { c: 'food', q: 'Paella, the rice dish cooked in a wide pan, comes from which country?', a: ['Spain', 'Italy', 'Mexico', 'Greece'] },
  { c: 'food', q: 'Guacamole is made mainly from which fruit?', a: ['Avocado', 'Lime', 'Green tomato', 'Kiwi'] },
  { c: 'food', q: 'What is the main ingredient in classic hummus?', a: ['Chickpeas', 'Lentils', 'Black beans', 'Green peas'] },
  { c: 'food', q: 'Marzipan is a sweet paste made from which nut?', a: ['Almond', 'Peanut', 'Cashew', 'Walnut'] },
  { c: 'food', q: 'Which spice gives most curry powders their yellow colour?', a: ['Turmeric', 'Paprika', 'Cumin', 'Cinnamon'] },
  { c: 'food', q: 'Which country grows the most coffee?', a: ['Brazil', 'Colombia', 'Ethiopia', 'Kenya'] },
  { c: 'food', q: 'The original Italian mozzarella was made from the milk of which animal?', a: ['Water buffalo', 'Goat', 'Sheep', 'Yak'] },
  { c: 'food', q: 'What is the most expensive spice by weight?', a: ['Saffron', 'Vanilla', 'Cardamom', 'Black pepper'] },
  { c: 'food', q: 'Real wasabi belongs to the same plant family as which vegetable?', a: ['Cabbage', 'Ginger', 'Onion', 'Potato'] },
  { c: 'food', q: 'Which fruit carries its seeds on the outside?', a: ['Strawberry', 'Raspberry', 'Kiwi', 'Blueberry'] },
  { c: 'food', q: 'Tofu is made from which bean?', a: ['Soybean', 'Kidney bean', 'Chickpea', 'Lima bean'] },
  { c: 'food', q: 'Which grain is used to make traditional Italian risotto?', a: ['Rice', 'Barley', 'Wheat', 'Oats'] },

  // ---- geography ----
  { c: 'geography', q: 'What is the capital city of Australia?', a: ['Canberra', 'Sydney', 'Melbourne', 'Perth'] },
  { c: 'geography', q: 'Which is the longest river in South America?', a: ['Amazon', 'Paraná', 'Orinoco', 'Magdalena'] },
  { c: 'geography', q: 'Mount Everest sits on the border between Nepal and which country?', a: ['China', 'India', 'Bhutan', 'Pakistan'] },
  { c: 'geography', q: 'Which is the largest ocean on Earth?', a: ['Pacific', 'Atlantic', 'Indian', 'Arctic'] },
  { c: 'geography', q: 'What is the smallest country in the world by area?', a: ['Vatican City', 'Monaco', 'San Marino', 'Liechtenstein'] },
  { c: 'geography', q: 'Which is the largest hot desert in the world?', a: ['Sahara', 'Gobi', 'Kalahari', 'Mojave'] },
  { c: 'geography', q: 'The ancient city of Timbuktu is in which country?', a: ['Mali', 'Niger', 'Morocco', 'Egypt'] },
  { c: 'geography', q: 'Which US state is made up entirely of islands?', a: ['Hawaii', 'Alaska', 'Florida', 'Rhode Island'] },
  { c: 'geography', q: 'What is the capital city of Canada?', a: ['Ottawa', 'Toronto', 'Vancouver', 'Montreal'] },
  { c: 'geography', q: 'Which continent has the most countries?', a: ['Africa', 'Asia', 'Europe', 'South America'] },
  { c: 'geography', q: 'Which river flows through Cairo?', a: ['Nile', 'Tigris', 'Congo', 'Euphrates'] },
  { c: 'geography', q: 'What is the capital city of Iceland?', a: ['Reykjavík', 'Oslo', 'Helsinki', 'Nuuk'] },

  // ---- pop culture (before 2020) ----
  { c: 'pop', q: 'Which band released the album "Abbey Road" in 1969?', a: ['The Beatles', 'The Rolling Stones', 'The Who', 'The Kinks'] },
  { c: 'pop', q: 'In Disney\'s "The Lion King" (1994), what is Simba\'s father called?', a: ['Mufasa', 'Scar', 'Rafiki', 'Zazu'] },
  { c: 'pop', q: 'Which Nintendo character is a moustached plumber in a red cap?', a: ['Mario', 'Luigi', 'Wario', 'Toad'] },
  { c: 'pop', q: 'In "The Matrix" (1999), which colour pill does Neo take?', a: ['Red', 'Blue', 'Green', 'White'] },
  { c: 'pop', q: 'Who released the album "Thriller" in 1982?', a: ['Michael Jackson', 'Prince', 'Madonna', 'Stevie Wonder'] },
  { c: 'pop', q: 'Which Hogwarts house is Harry Potter sorted into?', a: ['Gryffindor', 'Slytherin', 'Hufflepuff', 'Ravenclaw'] },
  { c: 'pop', q: 'The TV sitcom "Friends" was set mainly in which city?', a: ['New York', 'Chicago', 'Los Angeles', 'Boston'] },
  { c: 'pop', q: 'Which block-building game was first released to the public in 2009?', a: ['Minecraft', 'Roblox', 'Terraria', 'Fortnite'] },
  { c: 'pop', q: 'In which year did the first iPhone go on sale?', a: ['2007', '2005', '2009', '2010'] },
  { c: 'pop', q: 'Which superhero\'s secret identity is Bruce Wayne?', a: ['Batman', 'Superman', 'Iron Man', 'Green Lantern'] },
  { c: 'pop', q: 'Which yellow, electric Pokémon is Ash\'s best-known partner?', a: ['Pikachu', 'Jigglypuff', 'Psyduck', 'Meowth'] },
  { c: 'pop', q: 'Which 1997 film features a ship that hits an iceberg on its first voyage?', a: ['Titanic', 'Poseidon', 'Waterworld', 'Jaws'] },

  // ---- animals ----
  { c: 'animals', q: 'What is the fastest land animal?', a: ['Cheetah', 'Lion', 'Pronghorn', 'Greyhound'] },
  { c: 'animals', q: 'How many hearts does an octopus have?', a: ['3', '1', '2', '8'] },
  { c: 'animals', q: 'What is a group of crows called?', a: ['A murder', 'A parliament', 'A pride', 'A gaggle'] },
  { c: 'animals', q: 'Which mammal can truly fly, not just glide?', a: ['Bat', 'Flying squirrel', 'Sugar glider', 'Flying lemur'] },
  { c: 'animals', q: 'What is the largest animal alive today?', a: ['Blue whale', 'African elephant', 'Whale shark', 'Giant squid'] },
  { c: 'animals', q: 'What is a baby kangaroo called?', a: ['Joey', 'Kit', 'Cub', 'Calf'] },
  { c: 'animals', q: 'Which living bird lays the largest eggs?', a: ['Ostrich', 'Emu', 'Albatross', 'Condor'] },
  { c: 'animals', q: 'What makes up almost all of a giant panda\'s diet?', a: ['Bamboo', 'Eucalyptus', 'Fish', 'Berries'] },
  { c: 'animals', q: 'Which lizard is famous for eyes that can move independently of each other?', a: ['Chameleon', 'Gecko', 'Iguana', 'Komodo dragon'] },
  { c: 'animals', q: 'How many legs does a spider have?', a: ['8', '6', '10', '12'] },
  { c: 'animals', q: 'What do we call an animal that is active mainly at night?', a: ['Nocturnal', 'Diurnal', 'Arboreal', 'Migratory'] },
  { c: 'animals', q: 'What do sea otters often do while they sleep so they don\'t drift apart?', a: ['Hold hands', 'Sing', 'Build nests', 'Bury themselves in sand'] },

  // ---- weird facts ----
  { c: 'weird', q: 'On which planet is a single day longer than its whole year?', a: ['Venus', 'Mercury', 'Mars', 'Uranus'] },
  { c: 'weird', q: 'Which food can stay edible for thousands of years if kept sealed?', a: ['Honey', 'Bread', 'Cheese', 'Butter'] },
  { c: 'weird', q: 'Bananas are very slightly what?', a: ['Radioactive', 'Magnetic', 'Poisonous', 'Electric'] },
  { c: 'weird', q: 'Which letter does not appear in the name of any US state?', a: ['Q', 'Z', 'X', 'J'] },
  { c: 'weird', q: 'How many is a "baker\'s dozen"?', a: ['13', '12', '14', '10'] },
  { c: 'weird', q: 'What is the national animal of Scotland?', a: ['Unicorn', 'Lion', 'Red deer', 'Golden eagle'] },
  { c: 'weird', q: 'Wombat droppings are famously what shape?', a: ['Cubes', 'Stars', 'Spirals', 'Pyramids'] },
  { c: 'weird', q: 'Which fruit was once called a "love apple"?', a: ['Tomato', 'Strawberry', 'Peach', 'Cherry'] },
  { c: 'weird', q: 'What is a group of flamingos called?', a: ['A flamboyance', 'A fluster', 'A fanfare', 'A feather'] },
  { c: 'weird', q: 'What is the dot over a lowercase "i" called?', a: ['A tittle', 'A jot', 'A speck', 'A serif'] },
  { c: 'weird', q: 'Hot water sometimes freezes faster than cold water. What is this called?', a: ['The Mpemba effect', 'The Doppler effect', 'The Leidenfrost effect', 'The Coriolis effect'] },
  { c: 'weird', q: 'Under its white-looking fur, what colour is a polar bear\'s skin?', a: ['Black', 'White', 'Pink', 'Grey'] },

  // ---- the internet ----
  { c: 'internet', q: 'In a web address, what does "www" stand for?', a: ['World Wide Web', 'Wide World Web', 'Web World Wide', 'World Web Window'] },
  { c: 'internet', q: 'In an email address, what comes after the "@"?', a: ['The domain', 'The password', 'The username', 'The subject'] },
  { c: 'internet', q: 'Which company bought YouTube in 2006?', a: ['Google', 'Yahoo', 'Microsoft', 'Facebook'] },
  { c: 'internet', q: 'In which year was Wikipedia launched?', a: ['2001', '1998', '2004', '1995'] },
  { c: 'internet', q: 'What does the chat shorthand "LOL" stand for?', a: ['Laughing out loud', 'Lots of love', 'Lord of laughs', 'Log on later'] },
  { c: 'internet', q: 'What does the "HTTP" in web addresses stand for?', a: ['HyperText Transfer Protocol', 'High Tech Transfer Program', 'Hyperlink Text Transport Path', 'Home Tool Transfer Protocol'] },
  { c: 'internet', q: 'Before 2017, what was the longest a tweet could be?', a: ['140 characters', '100 characters', '160 characters', '280 characters'] },
  { c: 'internet', q: 'The internet-famous "Grumpy Cat" was really named what?', a: ['Tardar Sauce', 'Mr. Whiskers', 'Fluffernutter', 'Grumbles'] },
  { c: 'internet', q: 'Where was the very first YouTube video, uploaded in 2005, filmed?', a: ['At a zoo', 'On a beach', 'At a skate park', 'In a kitchen'] },
  { c: 'internet', q: 'What is unwanted bulk email usually called?', a: ['Spam', 'Cookies', 'Phishing', 'Trolling'] },
  { c: 'internet', q: 'A CAPTCHA test is mainly meant to tell apart which two things?', a: ['Humans and bots', 'Cats and dogs', 'Spam and email', 'Phones and laptops'] },
  { c: 'internet', q: 'What was Google\'s search engine called before it was named Google?', a: ['BackRub', 'SearchMe', 'PageFind', 'WebCrawler'] },
  { c: 'internet', q: 'What does "GIF" stand for?', a: ['Graphics Interchange Format', 'Graphic Image File', 'General Image Format', 'Great Internet Funnies'] },
];
