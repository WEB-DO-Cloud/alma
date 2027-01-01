export function skippedImageMarker(name: string): string {
  return `[image: ${name} (skipped by the sender)]`;
}

/** Prefix for an inbound audio transcript shown to the model when the opt-in flag is on. */
export const INBOUND_AUDIO_TRANSCRIPT_PREFIX = "[Audio transcrito]:" as const;

/** Model-facing note for inbound audio that could not be transcribed. */
export const INBOUND_AUDIO_UNTRANSCRIBED_NOTE =
  "[Audio no transcrito]: This audio could not be transcribed. Politely ask the sender to write it or resend it, and do not claim to have heard the audio." as const;
