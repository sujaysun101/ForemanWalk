// Original bytes, not request sizes. Reserve space for multipart metadata on save
// and base64 expansion plus JSON on analysis (4.5 MB Vercel / 10 MiB Next proxy).
export const photoLimits = process.env.VERCEL === "1"
  ? { save: 4_400_000, analyze: 3_360_000, perPhoto: 4_400_000 }
  : { save: 10_000_000, analyze: 7_850_000, perPhoto: 4_500_000 };
