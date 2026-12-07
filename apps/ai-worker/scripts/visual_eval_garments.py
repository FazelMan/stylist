"""The garments of the M2.2 Recall@20 test set (visual search, ADR 0021).

100 garments: for each, one product photo (the catalog side) and one photo of a person wearing it
(the buyer's query side) = 200 images; the first 30 also get a second product photo (another
shop's photo of the same item) to calibrate «همین را ارزان‌تر». Groups of near-identical
garments (same kind and color, another detail) make the set hard on purpose.

Each entry: (id, taxonomy category, wearer, English description).
"""

GARMENTS: list[tuple[str, str, str, str]] = [
    # t-shirts: confusers on print and color
    ("g001", "top.tshirt", "man", "plain white crew-neck cotton t-shirt"),
    ("g002", "top.tshirt", "man", "white crew-neck t-shirt with a small black logo on the chest"),
    ("g003", "top.tshirt", "woman", "white t-shirt with a large red heart print on the front"),
    ("g004", "top.tshirt", "man", "plain black crew-neck cotton t-shirt"),
    ("g005", "top.tshirt", "man", "black t-shirt with a white mountain graphic print"),
    ("g006", "top.tshirt", "woman", "navy and white horizontal striped t-shirt"),
    ("g007", "top.tshirt", "woman", "red and white thin striped t-shirt"),
    ("g008", "top.tshirt", "man", "heather gray v-neck t-shirt"),
    ("g009", "top.tshirt", "man", "olive green oversized t-shirt with a chest pocket"),
    ("g010", "top.tshirt", "woman", "pastel pink t-shirt with a small embroidered flower"),
    # shirts
    ("g011", "top.shirt", "man", "light blue oxford button-up shirt"),
    ("g012", "top.shirt", "man", "white formal button-up dress shirt"),
    ("g013", "top.shirt", "man", "red and black buffalo check flannel shirt"),
    ("g014", "top.shirt", "man", "blue and green tartan plaid flannel shirt"),
    ("g015", "top.shirt", "man", "denim chambray button-up shirt"),
    ("g016", "top.shirt", "man", "navy shirt with a small white polka dot pattern"),
    ("g017", "top.shirt", "woman", "beige linen button-up shirt with rolled sleeves"),
    ("g018", "top.shirt", "man", "black short-sleeve shirt with a tropical leaf print"),
    # blouses
    ("g019", "top.blouse", "woman", "cream silk blouse with a pussy-bow collar"),
    ("g020", "top.blouse", "woman", "white cotton blouse with broderie lace trim"),
    ("g021", "top.blouse", "woman", "emerald green satin blouse with puff sleeves"),
    ("g022", "top.blouse", "woman", "black chiffon blouse with small white dots"),
    ("g023", "top.blouse", "woman", "mustard yellow floral print blouse"),
    ("g024", "top.blouse", "woman", "light blue blouse with ruffled neckline"),
    # hoodies and sweatshirts
    ("g025", "top.sweatshirt", "man", "plain gray pullover hoodie with kangaroo pocket"),
    ("g026", "top.sweatshirt", "man", "black zip-up hoodie"),
    ("g027", "top.sweatshirt", "woman", "lilac oversized crewneck sweatshirt"),
    ("g028", "top.sweatshirt", "man", "navy hoodie with a white college letter print"),
    ("g029", "top.sweatshirt", "woman", "cream sweatshirt with a small embroidered heart"),
    ("g030", "top.sweatshirt", "man", "forest green half-zip fleece sweatshirt"),
    # knitwear
    ("g031", "top.knit", "woman", "cream cable-knit wool sweater"),
    ("g032", "top.knit", "man", "navy ribbed crew-neck sweater"),
    ("g033", "top.knit", "woman", "red turtleneck knit sweater"),
    ("g034", "top.knit", "woman", "multicolor fair isle pattern sweater"),
    ("g035", "top.knit", "man", "camel v-neck knit cardigan with buttons"),
    ("g036", "top.knit", "woman", "black and white striped knit sweater"),
    # crop tops
    ("g037", "top.crop", "woman", "white ribbed crop top"),
    ("g038", "top.crop", "woman", "black square-neck crop top"),
    ("g039", "top.crop", "woman", "pink gingham crop top with tie front"),
    ("g040", "top.crop", "woman", "sage green knitted crop cardigan"),
    # jackets
    ("g041", "outer.jacket", "man", "classic light-wash denim jacket"),
    ("g042", "outer.jacket", "man", "dark-wash denim jacket with sherpa collar"),
    ("g043", "outer.jacket", "man", "black leather biker jacket with silver zips"),
    ("g044", "outer.jacket", "woman", "brown suede jacket"),
    ("g045", "outer.jacket", "man", "olive green bomber jacket"),
    ("g046", "outer.jacket", "man", "black nylon bomber jacket with orange lining"),
    ("g047", "outer.jacket", "woman", "beige cropped quilted puffer jacket"),
    ("g048", "outer.jacket", "man", "navy windbreaker with white stripes on the sleeves"),
    # manteaus (long Iranian women's coats)
    ("g049", "outer.manteau", "woman", "long black linen manteau with front buttons"),
    ("g050", "outer.manteau", "woman", "long beige linen manteau with a belt"),
    ("g051", "outer.manteau", "woman", "long navy manteau with white embroidered cuffs"),
    ("g052", "outer.manteau", "woman", "long olive green open-front manteau"),
    ("g053", "outer.manteau", "woman", "long dusty pink manteau with side slits"),
    ("g054", "outer.manteau", "woman", "long black manteau with a small floral print"),
    ("g055", "outer.manteau", "woman", "long light gray kimono-style manteau"),
    ("g056", "outer.manteau", "woman", "long brown corduroy manteau with patch pockets"),
    # coats
    ("g057", "outer.coat", "woman", "camel double-breasted wool overcoat"),
    ("g058", "outer.coat", "man", "charcoal gray single-breasted wool overcoat"),
    ("g059", "outer.coat", "woman", "black long trench coat with belt"),
    ("g060", "outer.coat", "woman", "classic beige trench coat"),
    ("g061", "outer.coat", "man", "navy peacoat with gold buttons"),
    ("g062", "outer.coat", "woman", "red long wool coat"),
    # trousers
    ("g063", "bottom.trousers", "man", "beige chino trousers"),
    ("g064", "bottom.trousers", "man", "black slim tailored trousers"),
    ("g065", "bottom.trousers", "woman", "cream wide-leg pleated trousers"),
    ("g066", "bottom.trousers", "man", "olive cargo pants with side pockets"),
    ("g067", "bottom.trousers", "woman", "gray houndstooth check trousers"),
    ("g068", "bottom.trousers", "man", "navy jogger pants with drawstring"),
    # jeans
    ("g069", "bottom.jeans", "man", "light blue straight-leg jeans"),
    ("g070", "bottom.jeans", "man", "dark indigo slim jeans"),
    ("g071", "bottom.jeans", "woman", "black skinny jeans"),
    ("g072", "bottom.jeans", "woman", "light blue ripped mom jeans"),
    ("g073", "bottom.jeans", "woman", "white wide-leg jeans"),
    ("g074", "bottom.jeans", "man", "gray washed baggy jeans"),
    # skirts
    ("g075", "bottom.skirt", "woman", "black pleated midi skirt"),
    ("g076", "bottom.skirt", "woman", "beige pleated midi skirt"),
    ("g077", "bottom.skirt", "woman", "blue denim maxi skirt with front slit"),
    ("g078", "bottom.skirt", "woman", "red tartan plaid long skirt"),
    ("g079", "bottom.skirt", "woman", "floral print flowy maxi skirt"),
    ("g080", "bottom.skirt", "woman", "green satin slip midi skirt"),
    # shorts
    ("g081", "bottom.shorts", "man", "khaki chino shorts"),
    ("g082", "bottom.shorts", "man", "light denim shorts with frayed hem"),
    ("g083", "bottom.shorts", "man", "black athletic shorts with white side stripes"),
    ("g084", "bottom.shorts", "woman", "white linen shorts"),
    # dresses
    ("g085", "one.dress", "woman", "red floral wrap midi dress"),
    ("g086", "one.dress", "woman", "blue floral wrap midi dress"),
    ("g087", "one.dress", "woman", "black long-sleeve maxi dress"),
    ("g088", "one.dress", "woman", "white cotton shirt dress with buttons"),
    ("g089", "one.dress", "woman", "yellow sundress with thin straps"),
    ("g090", "one.dress", "woman", "navy polka dot long dress"),
    ("g091", "one.dress", "woman", "green velvet long evening dress"),
    ("g092", "one.dress", "woman", "beige knit sweater dress"),
    # jumpsuits
    ("g093", "one.jumpsuit", "woman", "black wide-leg jumpsuit"),
    ("g094", "one.jumpsuit", "woman", "denim utility jumpsuit"),
    ("g095", "one.jumpsuit", "woman", "rust orange linen jumpsuit with belt"),
    ("g096", "one.jumpsuit", "man", "olive green work coverall jumpsuit"),
    # sets
    ("g097", "set.full", "woman", "matching beige knit cardigan and wide trousers set"),
    ("g098", "set.full", "man", "matching gray tracksuit jacket and pants"),
    ("g099", "set.full", "woman", "matching pink satin shirt and trousers set"),
    ("g100", "set.full", "woman", "matching black blazer and trousers suit"),
]

# Garments that also get a second product photo (another shop's photo of the same item).
ALT_PRODUCT = [g[0] for g in GARMENTS[:30]]

PRODUCT_PROMPT = (
    "Professional e-commerce catalog photo of a {desc}, shown alone on a plain light gray "
    "background, front view, the whole garment visible, no person, no mannequin, no text."
)
ALT_PROMPT = (
    "Another online shop's catalog photo of exactly this garment (same color, pattern and "
    "details): hanging on a wooden hanger against a white wall, slightly angled, soft shadow, "
    "no person, no text."
)
WORN_PROMPT = (
    "A realistic phone photo of a young Iranian {who} wearing exactly this garment (same color, "
    "pattern, length and details), {pose}, natural daylight, a city street in Tehran in the "
    "background, other ordinary clothes for the rest of the outfit."
)
WHO = {
    "woman": "woman with a loose headscarf",
    "man": "man",
}
POSES = [
    "full body, standing and facing the camera",
    "three-quarter body, walking",
    "full body, standing slightly turned to the side",
]
