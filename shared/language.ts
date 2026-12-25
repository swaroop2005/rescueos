// Values shared with the browser. Keep provider schemas and clients on the server.
export const langs = ['en', 'hinglish', 'hi', 'ta'] as const
export type Lang = (typeof langs)[number]
export const slots = ['morning', 'afternoon', 'evening'] as const
export type Slot = (typeof slots)[number]
