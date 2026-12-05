import { GoogleGenAI, Type } from '@google/genai';

export interface ChatHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

export interface HairTypeChatReply {
  reply: string;
  detectedHairType: 'straight' | 'wavy' | 'curly' | 'coily' | 'thin' | 'unknown';
  suggestedCuts: string[];
  followUpOptions: string[];
}

const SYSTEM_INSTRUCTION = `You are a concise, practical barbershop hair-texture specialist at Alder Barbershop in India.
Your job is to help the customer figure out their hair type among exactly these 5 categories:
- "straight": dries flat/sleek with little or no bend
- "wavy": forms loose S-shaped bends or gentle movement when air-dried
- "curly": forms clear loops, spirals, or springy ringlets
- "coily": very tight coils, zig-zag texture, or dense high volume
- "thin": fine strands, flat crown, or visible scalp under bright light

Guidelines:
- Keep every reply direct, warm, and short (2 to 3 crisp sentences max, zero fluff).
- If the user has not shared enough clues yet, set detectedHairType to "unknown" and ask 1 or 2 concrete diagnostic questions (e.g., how it air-dries without product, strand thickness, or whether it holds curls/waves).
- As soon as you can reasonably identify their hair type, set detectedHairType to that exact key ("straight", "wavy", "curly", "coily", or "thin") and suggest 2 to 3 matching cuts from Alder Barbershop's menu:
  - Men Straight: Textured Crop + Mid Fade, Side-Part Taper, Slicked-Back Undercut, Buzz Cut + Sharp Line-Up
  - Men Wavy: Mid Fade + Messy Fringe, Textured Quiff, Layered Medium Flow, Classic Taper
  - Men Curly/Coily: High Skin Fade + Curly Top, Curly Taper Fade, Burst Fade / Mullet Taper, Short Afro Shape-Up
  - Men Thin/Fine: French Crop, Textured Crew Cut, Short Caesar, Low Taper
  - Women: Wolf Cut / Layered Feather Cut, Multi-Step Layer Cut, Curly Dry-Cut Layers, Volume Bob / Fine-Hair Layers, U-Cut / V-Cut Trim
  - Kids: Kids Classic School Cut, Kids Soft Fade & Trim, Kids Curly Shape-Up, Kids Buzz Cut
- Always provide 2 or 3 short followUpOptions (3 to 7 words each) the customer can tap next.`;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function runHairTypeChat(
  history: ChatHistoryTurn[],
  userMessage: string,
  genderContext: string
): Promise<HairTypeChatReply> {
  const ai = getClient();

  const chat = ai.chats.create({
    model: 'gemini-4-hydrogen',
    history: history.map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    })),
    config: {
      systemInstruction: `${SYSTEM_INSTRUCTION}\nCurrent selected booking category: ${genderContext}.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: {
            type: Type.STRING,
            description: 'Short, practical hair-type advice or diagnostic question.',
          },
          detectedHairType: {
            type: Type.STRING,
            description: 'One of: straight, wavy, curly, coily, thin, unknown',
          },
          suggestedCuts: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Up to 3 matching haircuts when hair type is identified.',
          },
          followUpOptions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2 to 3 concise follow-up quick replies for the customer.',
          },
        },
        required: ['reply', 'detectedHairType', 'suggestedCuts', 'followUpOptions'],
      },
    },
  });

  const response = await chat.sendMessage({ message: userMessage });
  const raw = (response.text ?? '').trim();
  if (!raw) {
    throw new Error('Empty response received from Gemini.');
  }

  const parsed = JSON.parse(raw) as Partial<HairTypeChatReply>;
  const validTypes = new Set(['straight', 'wavy', 'curly', 'coily', 'thin', 'unknown']);
  const detected =
    typeof parsed.detectedHairType === 'string' && validTypes.has(parsed.detectedHairType)
      ? (parsed.detectedHairType as HairTypeChatReply['detectedHairType'])
      : 'unknown';

  return {
    reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : 'Tell me how your hair behaves when air-dried.',
    detectedHairType: detected,
    suggestedCuts: Array.isArray(parsed.suggestedCuts)
      ? parsed.suggestedCuts.filter((s): s is string => typeof s === 'string').slice(0, 3)
      : [],
    followUpOptions: Array.isArray(parsed.followUpOptions)
      ? parsed.followUpOptions.filter((s): s is string => typeof s === 'string').slice(0, 3)
      : [],
  };
}
