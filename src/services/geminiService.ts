import { GoogleGenAI, Modality, Type } from "@google/genai";

export interface StoryPage {
  text: string;
  illustrationPrompt: string;
  imageUrl?: string;
  audioData?: string;
  isGenerating?: boolean;
}

export interface Story {
  title: string;
  pages: StoryPage[];
}

export class MagicStoryService {
  private get ai(): GoogleGenAI {
    // Note: process.env.API_KEY is injected when a user selects a paid key.
    // Fallback to GEMINI_API_KEY for free models.
    const apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY || "";
    return new GoogleGenAI({ apiKey });
  }

  async generateStory(topic: string): Promise<Story> {
    const response = await this.ai.models.generateContent({
      model: "gemini-3.1-pro-preview",
      contents: `Create a short, engaging children's story about: ${topic}. 
      The story should have exactly 5 pages. 
      For each page, provide the story text and a detailed prompt for an illustration.
      Return the result in JSON format.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            pages: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  text: { type: Type.STRING },
                  illustrationPrompt: { type: Type.STRING }
                },
                required: ["text", "illustrationPrompt"]
              }
            }
          },
          required: ["title", "pages"]
        }
      }
    });

    return JSON.parse(response.text || "{}") as Story;
  }

  async generateIllustration(prompt: string, size: "1K" | "2K" | "4K" = "1K"): Promise<string> {
    const response = await this.ai.models.generateContent({
      model: "gemini-3-pro-image-preview",
      contents: {
        parts: [{ text: `A beautiful, kid-friendly storybook illustration of: ${prompt}. Artistic style: soft watercolor and vibrant colors.` }]
      },
      config: {
        imageConfig: {
          aspectRatio: "1:1",
          imageSize: size
        }
      }
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    throw new Error("No image generated");
  }

  async generateSpeech(text: string): Promise<string> {
    const response = await this.ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [{ parts: [{ text: `Read this story page warmly and clearly for a child: ${text}` }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (base64Audio) {
      return `data:audio/mp3;base64,${base64Audio}`;
    }
    throw new Error("No audio generated");
  }

  async chat(message: string, history: any[] = []): Promise<string> {
    const chat = this.ai.chats.create({
      model: "gemini-3.1-pro-preview",
      config: {
        systemInstruction: "You are a friendly, magical owl named Barnaby who helps children with their stories. Keep your answers simple, encouraging, and magical. You live in the Magic Storybook.",
      },
    });

    const response = await chat.sendMessage({ message });
    return response.text || "I'm not sure what to say, little one!";
  }
}

export const storyService = new MagicStoryService();
