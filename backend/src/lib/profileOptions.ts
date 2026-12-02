/** Allowed values for profile-setup answers (the app shows the same lists). */
export const PROFILE_OPTIONS = {
  shopsFor: ['menswear', 'womenswear', 'both'],
  fitPreference: ['slim', 'regular', 'relaxed', 'oversized'],
  occupation: ['student', 'professional', 'business', 'homemaker', 'other'],
  dressCode: ['formal', 'business-casual', 'smart-casual', 'casual', 'uniform', 'none'],
  occasions: ['office', 'college', 'gym', 'parties', 'dates', 'weddings', 'festivals', 'travel', 'outdoors'],
  relationshipStatus: ['single', 'relationship', 'married'],
  temperatureFeel: ['cold', 'neutral', 'hot'],
  skinUndertone: ['warm', 'cool', 'neutral'],
  avoid: ['sleeveless', 'shorts', 'short-hemlines', 'tight-fits', 'bold-prints', 'bright-colours', 'heels', 'deep-necklines'],
} as const;
