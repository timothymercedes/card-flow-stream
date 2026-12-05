// Provider identifiers are opaque path segments, never caller-selected URLs.
export function ttsVoiceUrl(voiceId: unknown): string | null {
  if (typeof voiceId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(voiceId)) return null;
  return `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`;
}