export default function BrandMark({ size = 36 }: { size?: number }) {
  return <svg className="brand-mark" width={size} height={size} aria-hidden viewBox="0 0 44 40"
    fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
    <path d="M20 34C13 29 3 22 3 13 3 3 15 1 21 10 27 1 39 3 39 13c0 6-6 11-12 15-9 6-15 5-16 1-1-5 9-12 18-14" />
    <path fill="currentColor" stroke="none" d="M34 16q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9" />
  </svg>;
}
