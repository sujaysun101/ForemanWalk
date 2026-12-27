import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";

const ALLOWED_MEDIA_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

const MAX_BASE64_LENGTH = 10 * 1024 * 1024; // ~7.5 MB decoded image

export async function POST(req: NextRequest) {
  let body: { imageBase64?: unknown; mediaType?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body" },
      { status: 400 }
    );
  }

  const { imageBase64, mediaType } = body ?? {};
  if (typeof imageBase64 !== "string" || imageBase64.trim().length === 0) {
    return NextResponse.json(
      { error: "imageBase64 is required and must be a non-empty string" },
      { status: 400 }
    );
  }
  if (imageBase64.length > MAX_BASE64_LENGTH) {
    return NextResponse.json(
      { error: "Image payload exceeds the 10 MB limit" },
      { status: 413 }
    );
  }

  const resolvedMediaType =
    typeof mediaType === "string" && mediaType.trim().length > 0
      ? mediaType.trim()
      : "image/jpeg";
  if (!ALLOWED_MEDIA_TYPES.has(resolvedMediaType)) {
    return NextResponse.json(
      {
        error: `Unsupported mediaType. Allowed types: ${Array.from(
          ALLOWED_MEDIA_TYPES
        ).join(", ")}`,
      },
      { status: 400 }
    );
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: "Site analysis service is not configured (missing API key)" },
      { status: 503 }
    );
  }

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  let message: Anthropic.Message;
  try {
    message = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 2048,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: resolvedMediaType as
                  | "image/jpeg"
                  | "image/png"
                  | "image/gif"
                  | "image/webp",
                data: imageBase64.trim(),
              },
            },
            {
              type: "text",
              text: `You are a construction site safety reviewer. Analyze this image and return a JSON object with this exact structure:
{
  "safetyScore": 85,
  "violations": [
    {
      "type": "PPE Missing",
      "severity": "high",
      "description": "specific description of the violation",
      "location": "where in the image",
      "recommendation": "how to fix"
    }
  ],
  "compliantItems": ["list of safety items correctly in place"],
  "immediateActions": ["urgent actions required right now"],
  "incidentLogEntry": "formal incident log text for documentation"
}

safetyScore is 0-100. severity must be: low, medium, high, or critical. type must be one of: PPE Missing, Unsafe Condition, Equipment Hazard, Environmental.
Return ONLY valid JSON. If not a construction/work site, still analyze for any safety concerns.`,
            },
          ],
        },
      ],
    });
  } catch {
    return NextResponse.json(
      { error: "Site analysis provider request failed. Please retry." },
      { status: 502 }
    );
  }

  const content = message.content[0];
  if (!content || content.type !== "text") {
    return NextResponse.json(
      { error: "Unexpected response from analysis provider" },
      { status: 502 }
    );
  }

  try {
    const text = content.text.trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON found");
    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    const rawScore = Number(parsed.safetyScore);
    const safetyScore = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 0;

    return NextResponse.json({
      safetyScore,
      violations: Array.isArray(parsed.violations) ? parsed.violations : [],
      compliantItems: Array.isArray(parsed.compliantItems)
        ? parsed.compliantItems
        : [],
      immediateActions: Array.isArray(parsed.immediateActions)
        ? parsed.immediateActions
        : [],
      incidentLogEntry:
        typeof parsed.incidentLogEntry === "string"
          ? parsed.incidentLogEntry
          : "",
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to parse analysis" },
      { status: 502 }
    );
  }
}
