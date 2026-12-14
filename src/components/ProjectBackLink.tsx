"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  clearProjectNavigation,
  markProjectReturn,
  type ProjectOriginRecord,
  readProjectOrigin,
} from "@/lib/project-navigation";

export function ProjectBackLink({ slug }: { slug: string }) {
  const [origin, setOrigin] = useState<ProjectOriginRecord | null>(null);

  useEffect(() => {
    const record = readProjectOrigin(slug);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads sessionStorage navigation origin after hydration
    setOrigin(record);
    if (!record) {
      clearProjectNavigation();
    }
  }, [slug]);

  const href = origin?.path ?? "/projects";
  const label =
    origin?.path === "/" ? "Back to portfolio" : "Back to projects";

  const handleClick = () => {
    if (origin) markProjectReturn(origin);
  };

  return (
    <Link
      href={href}
      onClick={handleClick}
      className="link mb-10 inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-fg"
    >
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
      {label}
    </Link>
  );
}
