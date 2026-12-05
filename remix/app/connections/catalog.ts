// Shared service presentation; adapters remain the source of authentication behavior.
export type ServiceGroup = { id: string; name: string; icon: string; about: string };
const groups: Record<string, ServiceGroup> = {
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    icon: '✳️',
    about: 'Save separate ChatGPT identities. Hosted sign-in requires an approved OpenAI client.'
  },
  google: {
    id: 'google',
    name: 'Google',
    icon: '🌈',
    about: 'Keep personal and work accounts together. Choose each service to grant only the access you need.'
  },
  meta: { id: 'meta', name: 'Meta', icon: '💬', about: 'Connect Facebook and Instagram accounts independently.' },
  reddit: { id: 'reddit', name: 'Reddit', icon: '👽', about: 'Your signed-in account and public communities.' },
  mastodon: { id: 'mastodon', name: 'Mastodon', icon: '🐘', about: 'Your home timeline and public profiles.' },
  bluesky: { id: 'bluesky', name: 'Bluesky', icon: '🦋', about: 'Your following timeline and public profiles.' },
  github: { id: 'github', name: 'GitHub', icon: '🐙', about: 'Follow public account activity.' }
};
export const serviceGroupFor = (provider: { id: string; name: string; icon: string }): ServiceGroup => {
  const id =
    provider.id.startsWith('google') || provider.id.startsWith('youtube') || provider.id.startsWith('gemini')
      ? 'google'
      : ['facebook', 'facebook-account', 'instagram'].includes(provider.id)
      ? 'meta'
      : provider.id.replace(/-account$/, '');
  return groups[id] || { id, name: provider.name, icon: provider.icon, about: '' };
};

// YouTube uses the shared Google app registration but is its own service card.
export const YOUTUBE_ACCOUNT_PROVIDER = 'youtube-account';
// The Gemini API accepts Google user OAuth (ai.google.dev/gemini-api/docs/oauth);
// it also uses the shared Google app registration as its own service card.
export const GEMINI_ACCOUNT_PROVIDER = 'gemini-account';
export const GEMINI_RETRIEVER_SCOPE = 'https://www.googleapis.com/auth/generative-language.retriever';
export const GOOGLE_CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
/** Google-family named service cards outside GOOGLE_SERVICES. */
export const GOOGLE_FAMILY_SERVICE_PROVIDERS: readonly string[] = [YOUTUBE_ACCOUNT_PROVIDER, GEMINI_ACCOUNT_PROVIDER];

export const GOOGLE_SERVICES = [
  { id: 'google', name: 'Google account', about: 'Save your Google identity for later actions. No mail, files, or calendar access.', scopes: [],
    namedOperations: ['google.profile', 'google.email'] },
  {
    id: 'google-drive',
    name: 'Google Drive',
    about: 'Read file names and metadata in your Drive.',
    scopes: ['https://www.googleapis.com/auth/drive.metadata.readonly']
  },
  {
    id: 'google-gmail',
    name: 'Gmail',
    about: 'Read email messages when you choose a Gmail action.',
    scopes: ['https://www.googleapis.com/auth/gmail.readonly']
  },
  {
    id: 'google-calendar',
    name: 'Google Calendar',
    about: 'Read your calendars and events.',
    scopes: ['https://www.googleapis.com/auth/calendar.readonly']
  },
  {
    id: 'google-docs',
    name: 'Google Docs',
    about: 'Read documents you select for a Docs action.',
    scopes: ['https://www.googleapis.com/auth/documents.readonly']
  },
  {
    id: 'google-sheets',
    name: 'Google Sheets',
    about: 'Read spreadsheets you select for a Sheets action.',
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']
  },
  {
    id: 'google-contacts',
    name: 'Google Contacts',
    about: 'Read contacts when you choose a Contacts action.',
    scopes: ['https://www.googleapis.com/auth/contacts.readonly']
  }
] as const;

// Provider consent choices are separate from the registered Thingtime actions.
// Google: developers.google.com/identity/protocols/oauth2/scopes
// Meta: Facebook Login permissions verified via the Graph permissions edge.
export const NAMED_PROVIDER_PERMISSIONS: Record<string, readonly { scope: string; label: string }[]> = {
  google: [{ scope: 'profile', label: 'Profile name and photo' }, { scope: 'email', label: 'Email address' }],
  'google-drive': [
    { scope: 'https://www.googleapis.com/auth/drive.metadata.readonly', label: 'View file metadata' },
    { scope: 'https://www.googleapis.com/auth/drive.readonly', label: 'Read and download Drive files' },
    { scope: 'https://www.googleapis.com/auth/drive.file', label: 'Create or edit files shared with the app' }
  ],
  'google-calendar': [
    { scope: 'https://www.googleapis.com/auth/calendar.readonly', label: 'Read calendars and events' },
    { scope: 'https://www.googleapis.com/auth/calendar.events.readonly', label: 'Read events only' },
    { scope: 'https://www.googleapis.com/auth/calendar.events', label: 'Read and edit events' }
  ],
  'google-gmail': [
    { scope: 'https://www.googleapis.com/auth/gmail.metadata', label: 'View message headers and labels' },
    { scope: 'https://www.googleapis.com/auth/gmail.readonly', label: 'Read messages and settings' }
  ],
  'google-docs': [{ scope: 'https://www.googleapis.com/auth/documents.readonly', label: 'Read Google Docs' }],
  'google-sheets': [{ scope: 'https://www.googleapis.com/auth/spreadsheets.readonly', label: 'Read Google Sheets' }],
  'google-contacts': [{ scope: 'https://www.googleapis.com/auth/contacts.readonly', label: 'Read contacts' }],
  // YouTube scopes: developers.google.com/identity/protocols/oauth2/scopes#youtube
  [YOUTUBE_ACCOUNT_PROVIDER]: [
    { scope: 'https://www.googleapis.com/auth/youtube.readonly', label: 'View your YouTube account' },
    { scope: 'https://www.googleapis.com/auth/youtube', label: 'Manage your YouTube account' },
    { scope: 'https://www.googleapis.com/auth/youtube.upload', label: 'Manage your YouTube videos' },
    { scope: 'https://www.googleapis.com/auth/youtube.force-ssl', label: 'See, edit and permanently delete your YouTube videos, ratings, comments and captions' },
    { scope: 'https://www.googleapis.com/auth/yt-analytics.readonly', label: 'View YouTube Analytics reports for your content' }
  ],
  // Gemini API OAuth scopes, as used by Google's Gemini API OAuth quickstart.
  // cloud-platform is broad Google Cloud access; it is never requested by default.
  [GEMINI_ACCOUNT_PROVIDER]: [
    { scope: GEMINI_RETRIEVER_SCOPE, label: 'Use the Gemini API (generative-language.retriever)' },
    { scope: GOOGLE_CLOUD_PLATFORM_SCOPE, label: 'See, edit, configure and delete your Google Cloud data (cloud-platform, broad)' }
  ],
  // OpenID Connect identity claims released by an approved Sign in with ChatGPT client.
  chatgpt: [{ scope: 'profile', label: 'Profile name' }, { scope: 'email', label: 'Email address' }],
  'facebook-account': [{ scope: 'public_profile', label: 'Public profile' }, { scope: 'email', label: 'Email address' }],
  facebook: [{ scope: 'public_profile', label: 'Public profile' }, { scope: 'email', label: 'Email address' }, { scope: 'user_posts', label: 'Your posts' }]
};
