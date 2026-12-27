// Original bytes, not request sizes. Reserve space for multipart metadata on save
// and base64 expansion plus JSON on analysis (4.5 MB Vercel / 10 MiB Next proxy).
export const photoLimits = process.env.VERCEL === "1"
  ? { save: 4_400_000, analyze: 3_360_000, perPhoto: 4_400_000 }
  : { save: 10_000_000, analyze: 7_850_000, perPhoto: 4_500_000 };

export function photoSize(bytes: number) {
  return `${Math.ceil(bytes / 10_000) / 100} MB`;
}

export function photoError(files: File[], limits: typeof photoLimits) {
  for (const [index, file] of files.entries()) {
    if (!file.size) return `Photo ${index + 1} is empty. Remove it or choose another file.`;
    if (file.size > limits.perPhoto) {
      return `Photo ${index + 1} exceeds ${photoSize(limits.perPhoto)}. Remove it or choose a smaller file.`;
    }
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > limits.save) {
    return `Remove photos to stay within ${photoSize(limits.save)}. Your notes will stay here.`;
  }
  return "";
}
