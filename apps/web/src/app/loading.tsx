import { LinkLoader } from "@/components/LinkLoader";

export default function GlobalLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center ios-canvas">
      <LinkLoader label="Loading VIMS Events…" size="lg" />
    </div>
  );
}
