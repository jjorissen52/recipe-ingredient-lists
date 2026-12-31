/* Where things are in the store, in the order most people walk it. */
const AISLES = [
	['Produce', 'baby greens; basil; bell pepper; broccoli; butternut squash; carrot; cauliflower; celery; chard; cilantro; corn; curry leaves; dill; eggplant; garlic; ginger; green beans; green cabbage; green chili; green onion; herbs; jalapeno; lemon juice; lime; lime juice; lime zest; mixed vegetables; mushroom; onion; parsley; potato; red chili; spinach; squash; sweet potato; tomato; zucchini'],
	['Refrigerated', 'biscuit dough; butter; cream; cream cheese; cheese tortellini; milk; mozzarella; parmesan; shredded cheese; sour cream; yogurt; cashew cream; cashew milk; miso; non-dairy cream; non-dairy milk; non-dairy sour cream; non-dairy yogurt; oat milk; orange juice; pesto; refrigerated biscuits; salsa; seitan; tofu; vegan biscuit dough; vegan butter; vegan cheese shreds; vegan chicken; vegan cream cheese; vegan mozzarella; vegan parmesan; vegan sausage; vegan sausage patties; vegan tortellini; veggie grounds'],
	['Frozen', 'hash browns; puff pastry'],
	['Cans and jars', 'artichoke hearts; cream of celery soup; cream of mushroom soup; gluten-free vegan cream of mushroom soup; vegan cream of celery soup; vegan cream of mushroom soup; broth; chickpeas; coconut milk; cooked lentils; diced tomatoes; pasta sauce; pickled jalapeno; stock; sun-dried tomato; tomato paste; tomato puree; tomato sauce; white beans'],
	['Pasta, rice and bread', 'basmati rice; bread; breadcrumbs; lasagna sheets; no-boil lasagna sheets; pasta; potato gnocchi; ramen noodles; rice noodles; tortilla chips; udon noodles'],
	['Oils, sauces and condiments', 'balsamic vinegar; chili garlic sauce; coconut aminos; ginger garlic paste; gochujang; ketchup; liquid smoke; mustard; oil; olive oil; red wine; rice vinegar; sambal oelek; schezwan sauce; sesame oil; soy sauce; sweet soy sauce; tamari; vegan worcestershire sauce; white vinegar; white wine'],
	['Baking, nuts and dry goods', 'almond butter; almond flour; almonds; arrowroot starch; cashews; cornstarch; flour; hemp seeds; maple syrup; molasses; nutritional yeast; oats; peanut butter; peanuts; pecans; pumpkin seeds; rice flour; shredded coconut; soy curls; split red lentils; sugar; sunflower seed butter; sunflower seeds; tapioca starch; walnuts'],
	['Spices', 'allspice; bay leaf; berbere spice; black cardamom pods; black pepper; black peppercorns; black salt; cajun spice; cardamom; cardamom pods; cayenne; chaat masala; chili powder blend; chipotle chili powder; chipotle pepper flakes; cinnamon; cinnamon stick; coriander seeds; cumin; cumin seeds; curry powder; dried basil; dried fenugreek leaves; dried parsley; dried sage; dried thyme; fennel seeds; garam masala; garlic powder; ground cloves; ground coriander; ground ginger; harissa spice; italian herbs; kashmiri chili powder; msg; mustard powder; nutmeg; onion powder; oregano; paprika; poppy seeds; red chili powder; red pepper flakes; salt; sesame seeds; smoked paprika; tajin seasoning; thyme; turmeric; whole cloves']
];

const BY_ITEM = new Map(AISLES.flatMap(([aisle, items]) => items.split('; ').map((item) => [item, aisle])));

export const OTHER_AISLE = 'Everything else';
export const aisleFor = (item) => BY_ITEM.get(item) || BY_ITEM.get(item.replace(/^gluten-free /, '')) || OTHER_AISLE;

/** The list split by aisle, with the things you probably own already kept apart. */
export function groupByAisle(summary) {
	const order = [...AISLES.map(([aisle]) => aisle), OTHER_AISLE];
	return [
		...order
			.map((title) => ({ title, items: summary.main.filter((item) => aisleFor(item.key) === title) }))
			.filter((group) => group.items.length),
		...(summary.pantry.length ? [{ title: 'Check you have', items: summary.pantry }] : [])
	];
}
