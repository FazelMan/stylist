// The 100 test queries of the M2.1 quality gate, each with the judge's reading of what the shopper
// wants. Mix: plain categories, seller synonyms and Finglish, Arabic letters and missing ZWNJ, colors,
// fits, materials, gender, sizes and prices in words and digits. The owner reviews and amends these
// judgments (human checklist in docs/PROGRESS.md, M2.1).
import type { EvalQuery } from './judge';

const M = 10_000_000; // one million toman in rial
const K = 10_000; // one thousand toman in rial

export const QUERIES: readonly EvalQuery[] = [
  // Categories and seller synonyms
  { q: 'مانتو', want: { category: ['outer.manteau'] } },
  { q: 'روپوش', want: { category: ['outer.manteau'] } },
  { q: 'پالتو', want: { category: ['outer.coat'] } },
  { q: 'کاپشن', want: { category: ['outer.jacket'] } },
  { q: 'کت', want: { category: ['outer.jacket', 'set.full'] } },
  { q: 'تیشرت', want: { category: ['top.tshirt'] } },
  { q: 'تی شرت', want: { category: ['top.tshirt'] } },
  { q: 'tshirt', want: { category: ['top.tshirt'] } },
  { q: 'هودی', want: { category: ['top.sweatshirt'] } },
  { q: 'hoodie', want: { category: ['top.sweatshirt'] } },
  { q: 'سوییشرت', want: { category: ['top.sweatshirt'] } },
  { q: 'بافت', want: { category: ['top.knit'] } },
  { q: 'پلیور', want: { category: ['top.knit'] } },
  { q: 'شومیز', want: { category: ['top.blouse'] } },
  { q: 'بلوز', want: { category: ['top.blouse'] } },
  { q: 'کراپ', want: { category: ['top.crop'] } },
  { q: 'نیم تنه', want: { category: ['top.crop'] } },
  { q: 'شلوار جین', want: { category: ['bottom.jeans'] } },
  { q: 'شلوار لی', want: { category: ['bottom.jeans'] } },
  { q: 'jeans', want: { category: ['bottom.jeans'] } },
  { q: 'دامن', want: { category: ['bottom.skirt'] } },
  { q: 'شلوارک', want: { category: ['bottom.shorts'] } },
  { q: 'شورتک', want: { category: ['bottom.shorts'] } },
  { q: 'سرهمی', want: { category: ['one.jumpsuit'] } },
  { q: 'لباس مجلسی', want: { category: ['one.dress'] } },
  { q: 'ماکسی', want: { category: ['one.dress'] } },
  { q: 'ست', want: { category: ['set.full'] } },
  { q: 'کت و شلوار', want: { category: ['set.full'] } },
  { q: 'پنتس', want: { category: ['bottom.trousers'] } },

  // Colors (including Arabic letters and synonyms)
  { q: 'مانتو مشکی', want: { category: ['outer.manteau'], color: 'مشکی' } },
  { q: 'مانتو سياه', want: { category: ['outer.manteau'], color: 'مشکی' } },
  { q: 'هودی طوسی', want: { category: ['top.sweatshirt'], color: 'طوسی' } },
  { q: 'هودی خاکستری', want: { category: ['top.sweatshirt'], color: 'طوسی' } },
  { q: 'تیشرت سفید', want: { category: ['top.tshirt'], color: 'سفید' } },
  { q: 'white tshirt', want: { category: ['top.tshirt'], color: 'سفید' } },
  { q: 'شلوار کرم', want: { category: ['bottom.trousers', 'bottom.jeans'], color: 'کرم' } },
  { q: 'شلوار بژ', want: { category: ['bottom.trousers', 'bottom.jeans'], color: 'کرم' } },
  { q: 'دامن سرمه ای', want: { category: ['bottom.skirt'], color: 'سرمه‌ای' } },
  { q: 'پالتو قهوه‌ای', want: { category: ['outer.coat'], color: 'قهوه‌ای' } },
  { q: 'بافت زرشکی', want: { category: ['top.knit'], color: 'زرشکی' } },
  { q: 'شومیز صورتی', want: { category: ['top.blouse'], color: 'صورتی' } },
  { q: 'کاپشن سبز', want: { category: ['outer.jacket'], color: 'سبز' } },
  { q: 'لباس مجلسی قرمز', want: { category: ['one.dress'], color: 'قرمز' } },
  { q: 'جین آبی', want: { category: ['bottom.jeans'], color: 'آبی' } },
  { q: 'مانتو یشمی', want: { category: ['outer.manteau'], color: 'یشمی' } },

  // Fit and style
  { q: 'مانتو اوورسایز', want: { category: ['outer.manteau'], fit: 'OVERSIZED' } },
  { q: 'مانتو اورسایز', want: { category: ['outer.manteau'], fit: 'OVERSIZED' } },
  { q: 'oversize hoodie', want: { category: ['top.sweatshirt'], fit: 'OVERSIZED' } },
  { q: 'تیشرت اور سایز', want: { category: ['top.tshirt'], fit: 'OVERSIZED' } },
  { q: 'شلوار جذب', want: { category: ['bottom.trousers', 'bottom.jeans'], fit: 'SLIM' } },
  { q: 'جین اسلیم', want: { category: ['bottom.jeans'], fit: 'SLIM' } },
  { q: 'پیراهن جذب مردانه', want: { category: ['top.shirt'], fit: 'SLIM', gender: 'MALE' } },
  { q: 'بافت گشاد', want: { category: ['top.knit'], fit: 'OVERSIZED' } },
  { q: 'شلوار راحت', want: { category: ['bottom.trousers', 'bottom.jeans'], fit: 'RELAXED' } },
  { q: 'مانتو راه راه', want: { category: ['outer.manteau'], pattern: 'STRIPED' } },
  { q: 'پیراهن چهارخانه', want: { category: ['top.shirt'], pattern: 'CHECKED' } },
  { q: 'دامن گلدار', want: { category: ['bottom.skirt'], pattern: 'FLORAL' } },
  { q: 'مانتو اداری', want: { category: ['outer.manteau'], occasion: 'OFFICE' } },
  { q: 'شلوار رسمی', want: { category: ['bottom.trousers'], occasion: 'FORMAL' } },
  { q: 'ست اسپرت', want: { category: ['set.full'], occasion: 'SPORT' } },

  // Materials
  { q: 'مانتو لینن', want: { category: ['outer.manteau'], material: 'لینن' } },
  { q: 'linen manteau', want: { category: ['outer.manteau'], material: 'لینن' } },
  { q: 'شومیز حریر', want: { category: ['top.blouse'], material: 'ابریشم' } },
  { q: 'کت چرم', want: { category: ['outer.jacket'], material: 'چرم' } },
  { q: 'پالتو پشمی', want: { category: ['outer.coat'], material: 'پشمی' } },
  { q: 'تیشرت نخی', want: { category: ['top.tshirt'], material: 'نخی' } },
  { q: 'تیشرت پنبه', want: { category: ['top.tshirt'], material: 'نخی' } },
  { q: 'لباس مجلسی مخمل', want: { category: ['one.dress'], material: 'مخمل' } },
  { q: 'شلوار کرپ', want: { category: ['bottom.trousers'], material: 'کرپ' } },
  { q: 'مانتو کتان', want: { category: ['outer.manteau'], material: 'نخی' } },
  { q: 'لینن', want: { material: 'لینن' } },
  { q: 'مخمل مشکی', want: { material: 'مخمل', color: 'مشکی' } },

  // Gender
  { q: 'هودی مردانه', want: { category: ['top.sweatshirt'], gender: 'MALE' } },
  { q: 'هودی زنانه', want: { category: ['top.sweatshirt'], gender: 'FEMALE' } },
  { q: 'تیشرت مردانه مشکی', want: { category: ['top.tshirt'], gender: 'MALE', color: 'مشکی' } },
  { q: 'کاپشن آقایان', want: { category: ['outer.jacket'], gender: 'MALE' } },
  { q: 'جین زنانه', want: { category: ['bottom.jeans'], gender: 'FEMALE' } },
  { q: 'پالتو بانوان', want: { category: ['outer.coat'], gender: 'FEMALE' } },
  { q: 'شلوارک مردانه', want: { category: ['bottom.shorts'], gender: 'MALE' } },

  // Size
  { q: 'مانتو سایز XL', want: { category: ['outer.manteau'], size: 'XL' } },
  { q: 'جین 38', want: { category: ['bottom.jeans'], size: '38' } },
  { q: 'تیشرت L', want: { category: ['top.tshirt'], size: 'L' } },
  { q: 'مانتو فری سایز', want: { category: ['outer.manteau'], size: 'FREE' } },

  // Prices in words and digits (toman)
  { q: 'مانتو زیر یک میلیون', want: { category: ['outer.manteau'], maxRial: M } },
  { q: 'مانتو زیر ۲ میلیون', want: { category: ['outer.manteau'], maxRial: 2 * M } },
  { q: 'هودی تا ۸۰۰ هزار تومان', want: { category: ['top.sweatshirt'], maxRial: 800 * K } },
  { q: 'تیشرت زیر ۵۰۰ تومن', want: { category: ['top.tshirt'], maxRial: 500 * K } },
  { q: 'پالتو بالای پنج میلیون', want: { category: ['outer.coat'], minRial: 5 * M } },
  {
    q: 'شلوار بین ۵۰۰ و ۹۰۰ هزار',
    want: { category: ['bottom.trousers'], minRial: 500 * K, maxRial: 900 * K },
  },
  { q: 'دامن ارزان زیر ششصد هزار', want: { category: ['bottom.skirt'], maxRial: 600 * K } },
  {
    q: 'کت زیر یک و نیم میلیون',
    want: { category: ['outer.jacket', 'set.full'], maxRial: (15 * M) / 10 },
  },
  {
    q: 'مانتو مشکی اوورسایز زیر دو میلیون',
    want: { category: ['outer.manteau'], color: 'مشکی', fit: 'OVERSIZED', maxRial: 2 * M },
  },
  {
    q: 'هودی مردانه طوسی تا یک میلیون',
    want: { category: ['top.sweatshirt'], gender: 'MALE', color: 'طوسی', maxRial: M },
  },

  // Longer natural queries
  {
    q: 'مانتو لینن کرم برای تابستان',
    want: { category: ['outer.manteau'], material: 'لینن', color: 'کرم' },
  },
  { q: 'یه تیشرت سفید نخی', want: { category: ['top.tshirt'], color: 'سفید', material: 'نخی' } },
  {
    q: 'خرید شلوار جین آبی زنانه',
    want: { category: ['bottom.jeans'], color: 'آبی', gender: 'FEMALE' },
  },
  {
    q: 'کت چرم مشکی مردانه',
    want: { category: ['outer.jacket'], material: 'چرم', color: 'مشکی', gender: 'MALE' },
  },
  { q: 'لباس مجلسی ماکسی مشکی', want: { category: ['one.dress'], color: 'مشکی' } },
  { q: 'بافت اورسایز کرم', want: { category: ['top.knit'], fit: 'OVERSIZED', color: 'کرم' } },
  {
    q: 'پیراهن مردانه سفید رسمی',
    want: { category: ['top.shirt'], gender: 'MALE', color: 'سفید', occasion: 'FORMAL' },
  },
];
