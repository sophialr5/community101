// Used everywhere a User gets joined in — attendee avatars, feed authorship, group
// member lists — so a future query can't accidentally leak an Account-joined token
// (architecture.md Data access: "a named, reused projection is what actually prevents
// that, not just the current table layout"). `image` matches schema.prisma's actual
// field name (Google's OAuth `picture` claim), not architecture.md's `image_url`.
export const PUBLIC_USER_SELECT = {
  id: true,
  name: true,
  image: true,
} as const;
