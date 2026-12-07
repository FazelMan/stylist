/**
 * M2.3 golden set: size charts in the style of retail brands. Each product has its garment measurements (flat, cm, MERCHANT_MEASURED) and the brand's body chart (circumference ranges per size). The judged size of a body is the chart row it was taken from. Bodies: low edge + 1, middle, high edge - 1 of every row (all keys together).
 */
export interface GoldenProduct {
  name: string;
  categoryId: string;
  gender: 'FEMALE' | 'MALE';
  fit: string;
  stretch: string;
  sizes: string[];
  garment: Record<string, number[]>;
  body: Partial<Record<'chest' | 'waist' | 'hip', [number, number][]>>;
}

export const GOLDEN: GoldenProduct[] = [
  {
    name: 'men tee regular',
    categoryId: 'top.tshirt',
    gender: 'MALE',
    fit: 'REGULAR',
    stretch: 'LOW',
    sizes: ['S', 'M', 'L', 'XL', '2XL'],
    garment: {
      chest_flat: [50, 53, 56, 59, 62],
    },
    body: {
      chest: [
        [86, 92],
        [92, 98],
        [98, 104],
        [104, 110],
        [110, 116],
      ],
    },
  },
  {
    name: 'women tee regular',
    categoryId: 'top.tshirt',
    gender: 'FEMALE',
    fit: 'REGULAR',
    stretch: 'MEDIUM',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    garment: {
      chest_flat: [43, 45.5, 48, 51, 54],
    },
    body: {
      chest: [
        [78, 82],
        [82, 86],
        [86, 90],
        [90, 95],
        [95, 100],
      ],
    },
  },
  {
    name: 'men oxford shirt regular',
    categoryId: 'top.shirt',
    gender: 'MALE',
    fit: 'REGULAR',
    stretch: 'NONE',
    sizes: ['S', 'M', 'L', 'XL'],
    garment: {
      chest_flat: [54, 57, 60, 63],
    },
    body: {
      chest: [
        [86, 92],
        [92, 98],
        [98, 104],
        [104, 110],
      ],
    },
  },
  {
    name: 'men shirt slim',
    categoryId: 'top.shirt',
    gender: 'MALE',
    fit: 'SLIM',
    stretch: 'NONE',
    sizes: ['S', 'M', 'L', 'XL'],
    garment: {
      chest_flat: [50, 53, 56, 59],
    },
    body: {
      chest: [
        [86, 92],
        [92, 98],
        [98, 104],
        [104, 110],
      ],
    },
  },
  {
    name: 'women blouse regular',
    categoryId: 'top.blouse',
    gender: 'FEMALE',
    fit: 'REGULAR',
    stretch: 'NONE',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    garment: {
      chest_flat: [47, 49.5, 52, 55, 58],
    },
    body: {
      chest: [
        [80, 84],
        [84, 88],
        [88, 92],
        [92, 97],
        [97, 102],
      ],
    },
  },
  {
    name: 'women manteau regular (EU sizes)',
    categoryId: 'outer.manteau',
    gender: 'FEMALE',
    fit: 'REGULAR',
    stretch: 'NONE',
    sizes: ['36', '38', '40', '42', '44'],
    garment: {
      chest_flat: [50, 52.5, 55, 58, 61],
    },
    body: {
      chest: [
        [82, 86],
        [86, 90],
        [90, 95],
        [95, 100],
        [100, 106],
      ],
    },
  },
  {
    name: 'men bomber jacket regular',
    categoryId: 'outer.jacket',
    gender: 'MALE',
    fit: 'REGULAR',
    stretch: 'NONE',
    sizes: ['S', 'M', 'L', 'XL'],
    garment: {
      chest_flat: [56, 59, 62, 65],
    },
    body: {
      chest: [
        [86, 92],
        [92, 98],
        [98, 104],
        [104, 110],
      ],
    },
  },
  {
    name: 'men jeans slim (waist sizes)',
    categoryId: 'bottom.jeans',
    gender: 'MALE',
    fit: 'SLIM',
    stretch: 'LOW',
    sizes: ['30', '31', '32', '33', '34', '36'],
    garment: {
      waist_flat: [39, 40.5, 42, 43.5, 45, 48],
      hip_flat: [48, 49, 50.5, 52, 53, 56],
    },
    body: {
      waist: [
        [74, 78],
        [78, 81],
        [81, 84],
        [84, 87],
        [87, 91],
        [91, 97],
      ],
      hip: [
        [90, 94],
        [92, 96],
        [94, 98],
        [96, 100],
        [98, 102],
        [102, 108],
      ],
    },
  },
  {
    name: 'women trousers regular',
    categoryId: 'bottom.trousers',
    gender: 'FEMALE',
    fit: 'REGULAR',
    stretch: 'NONE',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    garment: {
      waist_flat: [33, 35, 37, 39.5, 42],
      hip_flat: [46, 48, 50, 52.5, 55],
    },
    body: {
      waist: [
        [61, 65],
        [65, 69],
        [69, 73],
        [73, 78],
        [78, 83],
      ],
      hip: [
        [86, 90],
        [90, 94],
        [94, 98],
        [98, 103],
        [103, 108],
      ],
    },
  },
  {
    name: 'women skirt regular',
    categoryId: 'bottom.skirt',
    gender: 'FEMALE',
    fit: 'REGULAR',
    stretch: 'NONE',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    garment: {
      waist_flat: [33, 35, 37, 39.5, 42],
      hip_flat: [47, 49, 51, 53.5, 56],
    },
    body: {
      waist: [
        [61, 65],
        [65, 69],
        [69, 73],
        [73, 78],
        [78, 83],
      ],
      hip: [
        [86, 90],
        [90, 94],
        [94, 98],
        [98, 103],
        [103, 108],
      ],
    },
  },
  {
    name: 'women dress regular',
    categoryId: 'one.dress',
    gender: 'FEMALE',
    fit: 'REGULAR',
    stretch: 'LOW',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
    garment: {
      chest_flat: [44, 46, 48, 50.5, 53],
      waist_flat: [36, 38, 40, 42.5, 45],
      hip_flat: [47, 49, 51, 53.5, 56],
    },
    body: {
      chest: [
        [80, 84],
        [84, 88],
        [88, 92],
        [92, 97],
        [97, 102],
      ],
      waist: [
        [61, 65],
        [65, 69],
        [69, 73],
        [73, 78],
        [78, 83],
      ],
      hip: [
        [86, 90],
        [90, 94],
        [94, 98],
        [98, 103],
        [103, 108],
      ],
    },
  },
  {
    name: 'men sweatshirt relaxed',
    categoryId: 'top.sweatshirt',
    gender: 'MALE',
    fit: 'RELAXED',
    stretch: 'MEDIUM',
    sizes: ['S', 'M', 'L', 'XL'],
    garment: {
      chest_flat: [55, 58, 61, 64],
    },
    body: {
      chest: [
        [86, 92],
        [92, 98],
        [98, 104],
        [104, 110],
      ],
    },
  },
  {
    name: 'women oversized tee',
    categoryId: 'top.tshirt',
    gender: 'FEMALE',
    fit: 'OVERSIZED',
    stretch: 'LOW',
    sizes: ['S', 'M', 'L'],
    garment: {
      chest_flat: [56, 59, 62],
    },
    body: {
      chest: [
        [80, 86],
        [86, 92],
        [92, 98],
      ],
    },
  },
];
