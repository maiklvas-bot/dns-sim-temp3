/** Значок монитора с номером, как в принятом образце; без номера — оба монитора. */
export default function MonitorIcon({ n }: { n: 0 | 1 | 2 }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {n ? (
        <>
          <rect x="3" y="5" width="26" height="18" rx="3" />
          <path d="M16 23v4M11 27h10" />
          <text x="16" y="18.6" textAnchor="middle" fontSize="13" fontWeight="900" fill="currentColor" stroke="none">{n}</text>
        </>
      ) : (
        <>
          <rect x="1.5" y="7" width="13.5" height="14" rx="2.4" />
          <rect x="17" y="7" width="13.5" height="14" rx="2.4" />
          <path d="M8.2 21v4M23.8 21v4M5 25h6.4M20.6 25H27" />
        </>
      )}
    </svg>
  );
}
