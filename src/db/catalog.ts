import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { services, shopSettings, staff } from './schema.ts';

export const COMBO_DISCOUNT_INR = 30;

let seedPromise: Promise<void> | null = null;

const INITIAL_STAFF = [
  {
    name: 'Staff 1',
    specialty: 'Fades & Tapers',
    workDays: [0, 1, 2, 3, 4, 5, 6],
    openTime: '09:00',
    closeTime: '20:00',
    active: true,
  },
  {
    name: 'Staff 2',
    specialty: 'Scissor Cuts & Beard',
    workDays: [1, 2, 3, 4, 5, 6],
    openTime: '10:00',
    closeTime: '20:00',
    active: true,
  },
  {
    name: 'Staff 3',
    specialty: 'Curly & Layered Cuts',
    workDays: [0, 2, 3, 4, 5, 6],
    openTime: '09:30',
    closeTime: '19:30',
    active: true,
  },
];

const INITIAL_SERVICES = [
  // Men - Straight top picks
  {
    name: 'Textured Crop + Mid Fade',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['straight', 'wavy', 'thin'],
    badge: 'TRENDING',
    description: 'Choppy crown texture paired with a crisp mid fade for low-effort daily styling.',
    durationMinutes: 35,
    neighborhoodPriceInr: 160,
    salonPriceInr: 200,
  },
  {
    name: 'Side-Part Taper',
    category: 'Basic Haircut',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['straight', 'thin'],
    badge: null,
    description: 'Clean comb-over parting with a neat scissor taper along the sides and nape.',
    durationMinutes: 30,
    neighborhoodPriceInr: 100,
    salonPriceInr: 120,
  },
  {
    name: 'Slicked-Back Undercut',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['straight', 'wavy'],
    badge: null,
    description: 'Disconnected short sides with length on top shaped to sweep smoothly back.',
    durationMinutes: 35,
    neighborhoodPriceInr: 170,
    salonPriceInr: 200,
  },
  {
    name: 'Buzz Cut + Sharp Line-Up',
    category: 'Basic Haircut',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['straight', 'coily', 'thin'],
    badge: 'TRENDING',
    description: 'Even guard clipper cut finished with a razor-sharp hairline and temple edge.',
    durationMinutes: 20,
    neighborhoodPriceInr: 100,
    salonPriceInr: 120,
  },

  // Men - Wavy top picks
  {
    name: 'Mid Fade + Messy Fringe',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['wavy', 'curly'],
    badge: null,
    description: 'Natural forward movement over the brow balanced by a clean mid skin taper.',
    durationMinutes: 35,
    neighborhoodPriceInr: 160,
    salonPriceInr: 190,
  },
  {
    name: 'Textured Quiff',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['wavy', 'straight'],
    badge: null,
    description: 'Lifted front volume with point-cut weight removal so waves stay structured.',
    durationMinutes: 35,
    neighborhoodPriceInr: 170,
    salonPriceInr: 200,
  },
  {
    name: 'Layered Medium Flow',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['wavy'],
    badge: null,
    description: 'Scissor-layered medium length that frames natural waves without bulk.',
    durationMinutes: 40,
    neighborhoodPriceInr: 180,
    salonPriceInr: 200,
  },
  {
    name: 'Classic Taper',
    category: 'Basic Haircut',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['wavy', 'straight'],
    badge: null,
    description: 'Timeless neighborhood cut with graduated sides and tidy neckline cleanup.',
    durationMinutes: 25,
    neighborhoodPriceInr: 100,
    salonPriceInr: 120,
  },

  // Men - Curly & Coily top picks
  {
    name: 'Burst Fade / Mullet Taper',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['curly', 'coily', 'wavy'],
    badge: 'HOT',
    description: 'Semicircular fade behind the ear leaving defined curls and tapered back flow.',
    durationMinutes: 40,
    neighborhoodPriceInr: 180,
    salonPriceInr: 200,
  },
  {
    name: 'High Skin Fade + Curly Top',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['curly', 'coily'],
    badge: null,
    description: 'High zero fade that highlights tight natural curls with balanced crown height.',
    durationMinutes: 35,
    neighborhoodPriceInr: 170,
    salonPriceInr: 200,
  },
  {
    name: 'Curly Taper Fade',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['curly', 'coily'],
    badge: null,
    description: 'Subtle temple and nape fade preserving full curl density across the sides.',
    durationMinutes: 35,
    neighborhoodPriceInr: 160,
    salonPriceInr: 190,
  },
  {
    name: 'Short Afro Shape-Up',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['coily', 'curly'],
    badge: null,
    description: 'Even sculptural shaping for dense coils finished with crisp perimeter detailing.',
    durationMinutes: 30,
    neighborhoodPriceInr: 150,
    salonPriceInr: 180,
  },

  // Men - Thin / Fine top picks
  {
    name: 'French Crop',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['thin', 'straight'],
    badge: null,
    description: 'Blunt short fringe and tight sides engineered to add visual crown density.',
    durationMinutes: 30,
    neighborhoodPriceInr: 150,
    salonPriceInr: 180,
  },
  {
    name: 'Textured Crew Cut',
    category: 'Stylish Fade',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['thin', 'straight', 'wavy'],
    badge: null,
    description: 'Short graduated crown with subtle texturizing that prevents flat parting.',
    durationMinutes: 30,
    neighborhoodPriceInr: 150,
    salonPriceInr: 180,
  },
  {
    name: 'Short Caesar',
    category: 'Basic Haircut',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['thin', 'straight'],
    badge: null,
    description: 'Uniform short cut brushed forward to disguise thinning temples cleanly.',
    durationMinutes: 25,
    neighborhoodPriceInr: 100,
    salonPriceInr: 120,
  },
  {
    name: 'Low Taper',
    category: 'Basic Haircut',
    gender: 'men',
    serviceKind: 'haircut',
    hairTypes: ['thin', 'wavy', 'straight'],
    badge: null,
    description: 'Clean low graduation around ears and nape while keeping fuller side coverage.',
    durationMinutes: 25,
    neighborhoodPriceInr: 100,
    salonPriceInr: 120,
  },

  // Men - Beard Styles
  {
    name: 'Stubble-to-Fade Combo',
    category: 'Beard Styling',
    gender: 'men',
    serviceKind: 'beard',
    hairTypes: ['straight', 'wavy', 'curly', 'coily', 'thin'],
    badge: 'HOT',
    description: 'Designer stubble blended seamlessly into sideburns with razor cheek lines.',
    durationMinutes: 20,
    neighborhoodPriceInr: 90,
    salonPriceInr: 100,
  },
  {
    name: 'Short Structured Corporate Beard',
    category: 'Beard Styling',
    gender: 'men',
    serviceKind: 'beard',
    hairTypes: ['straight', 'wavy', 'thin'],
    badge: 'TRENDING',
    description: 'Uniform short boxed beard with crisp jawline angle and neck razor cleanup.',
    durationMinutes: 20,
    neighborhoodPriceInr: 90,
    salonPriceInr: 100,
  },
  {
    name: 'Tapered Full Beard',
    category: 'Beard Styling',
    gender: 'men',
    serviceKind: 'beard',
    hairTypes: ['wavy', 'curly', 'coily'],
    badge: 'TRENDING',
    description: 'Full length sculpted at the chin with graduated cheeks and conditioning finish.',
    durationMinutes: 25,
    neighborhoodPriceInr: 100,
    salonPriceInr: 100,
  },
  {
    name: 'Clean Goatee + Mustache',
    category: 'Beard Styling',
    gender: 'men',
    serviceKind: 'beard',
    hairTypes: ['straight', 'wavy', 'curly', 'coily', 'thin'],
    badge: 'HOT',
    description: 'Sharp sculpted goatee and defined mustache with clean-shaven cheeks.',
    durationMinutes: 20,
    neighborhoodPriceInr: 80,
    salonPriceInr: 100,
  },
  {
    name: 'Zero-Machine Beard Trim',
    category: 'Beard Trim',
    gender: 'men',
    serviceKind: 'beard',
    hairTypes: ['straight', 'wavy', 'curly', 'coily', 'thin'],
    badge: null,
    description: 'Quick single-guard machine trim or zero clean-up with neat edge finish.',
    durationMinutes: 15,
    neighborhoodPriceInr: 60,
    salonPriceInr: 70,
  },

  // Women's Haircuts
  {
    name: 'Wolf Cut / Layered Feather Cut',
    category: 'Layer & Feather Cut',
    gender: 'women',
    serviceKind: 'haircut',
    hairTypes: ['wavy', 'straight', 'curly'],
    badge: 'HOT',
    description: 'Face-framing shaggy layers and feathered ends for effortless movement and volume.',
    durationMinutes: 45,
    neighborhoodPriceInr: 350,
    salonPriceInr: 450,
  },
  {
    name: 'Multi-Step Layer Cut',
    category: 'Layer & Feather Cut',
    gender: 'women',
    serviceKind: 'haircut',
    hairTypes: ['straight', 'wavy', 'coily'],
    badge: 'TRENDING',
    description: 'Graduated step layers that reduce heavy weight while preserving full length.',
    durationMinutes: 45,
    neighborhoodPriceInr: 320,
    salonPriceInr: 420,
  },
  {
    name: 'Curly Dry-Cut Layers',
    category: 'Layer & Feather Cut',
    gender: 'women',
    serviceKind: 'haircut',
    hairTypes: ['curly', 'coily'],
    badge: null,
    description: 'Curl-by-curl shaping to prevent triangular bulk and enhance natural bounce.',
    durationMinutes: 45,
    neighborhoodPriceInr: 350,
    salonPriceInr: 450,
  },
  {
    name: 'Volume Bob / Fine-Hair Layers',
    category: 'Layer & Feather Cut',
    gender: 'women',
    serviceKind: 'haircut',
    hairTypes: ['thin', 'straight'],
    badge: null,
    description: 'Blunt perimeter with light internal layers designed to lift fine strands.',
    durationMinutes: 40,
    neighborhoodPriceInr: 300,
    salonPriceInr: 380,
  },
  {
    name: 'U-Cut / V-Cut Trim',
    category: 'Basic Trim',
    gender: 'women',
    serviceKind: 'haircut',
    hairTypes: ['straight', 'wavy', 'curly'],
    badge: null,
    description: 'Rounded U or tapered V hemline cleanup removing split ends cleanly.',
    durationMinutes: 30,
    neighborhoodPriceInr: 200,
    salonPriceInr: 250,
  },
  {
    name: 'Basic Straight Cut / Trim',
    category: 'Basic Trim',
    gender: 'women',
    serviceKind: 'haircut',
    hairTypes: ['straight', 'thin', 'wavy', 'coily'],
    badge: null,
    description: 'Precision straight-across trim for crisp ends and everyday manageability.',
    durationMinutes: 25,
    neighborhoodPriceInr: 160,
    salonPriceInr: 220,
  },

  // Kids Haircuts (Under 12)
  {
    name: 'Kids Classic School Cut',
    category: 'Kids Under 12',
    gender: 'kids',
    serviceKind: 'haircut',
    hairTypes: ['straight', 'wavy', 'thin'],
    badge: null,
    description: 'Neat scissor-and-clipper cut keeping hair comfortable and school-ready.',
    durationMinutes: 20,
    neighborhoodPriceInr: 80,
    salonPriceInr: 100,
  },
  {
    name: 'Kids Soft Fade & Trim',
    category: 'Kids Under 12',
    gender: 'kids',
    serviceKind: 'haircut',
    hairTypes: ['wavy', 'curly', 'straight'],
    badge: 'TRENDING',
    description: 'Gentle low taper around the ears with playful scissor texture on top.',
    durationMinutes: 25,
    neighborhoodPriceInr: 90,
    salonPriceInr: 100,
  },
  {
    name: 'Kids Curly Shape-Up',
    category: 'Kids Under 12',
    gender: 'kids',
    serviceKind: 'haircut',
    hairTypes: ['curly', 'coily'],
    badge: null,
    description: 'Soft rounded trim that keeps natural curls tangle-free and easy to comb.',
    durationMinutes: 25,
    neighborhoodPriceInr: 90,
    salonPriceInr: 100,
  },
  {
    name: 'Kids Buzz Cut',
    category: 'Kids Under 12',
    gender: 'kids',
    serviceKind: 'haircut',
    hairTypes: ['straight', 'coily', 'thin'],
    badge: null,
    description: 'Fast, cool single-guard clipper cut with gentle neckline cleanup.',
    durationMinutes: 15,
    neighborhoodPriceInr: 70,
    salonPriceInr: 90,
  },
];

async function runSeed(): Promise<void> {
  await db.transaction(async (tx) => {
    const svcCount = await tx.select({ value: count() }).from(services);
    if ((svcCount[0]?.value ?? 0) === 0) {
      await tx.insert(services).values(INITIAL_SERVICES);
    }

    const staffCount = await tx.select({ value: count() }).from(staff);
    if ((staffCount[0]?.value ?? 0) === 0) {
      await tx.insert(staff).values(INITIAL_STAFF);
    }

    const settingsCount = await tx.select({ value: count() }).from(shopSettings);
    if ((settingsCount[0]?.value ?? 0) === 0) {
      await tx.insert(shopSettings).values({
        shopName: 'Alder Barbershop',
        openTime: '09:00',
        closeTime: '20:00',
        cancellationCutoffHours: 2,
        maxReschedules: 2,
      });
    }
  });
}

export async function ensureCatalogSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  await seedPromise;
}

export async function getActiveServiceById(id: number) {
  const rows = await db
    .select()
    .from(services)
    .where(eq(services.id, id))
    .limit(1);
  return rows[0] ?? null;
}
