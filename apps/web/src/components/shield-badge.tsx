import { Badge } from "./ui/badge";

export function ShieldBadge({ active }: { active: boolean }) {
  return active ? (
    <Badge tone="shield">
      <ShieldIcon /> OCR redaction enabled
    </Badge>
  ) : (
    <Badge tone="warn">
      <ShieldIcon /> Redaction status unknown
    </Badge>
  );
}

function ShieldIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}
