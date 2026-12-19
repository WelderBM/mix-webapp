"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { SafeImage } from "@/components/ui/SafeImage";

// Simple Single Balloon Icon
const BalloonIcon = ({ className }: { className?: string }) => (
  <svg
    aria-hidden="true"
    focusable="false"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    {/* Body */}
    <path d="M6 9a6 6 0 1 1 12 0c0 2.5-2 5-6 5s-6-2.5-6-5Z" />
    {/* Knot */}
    <path d="M12 14l-1 2h2l-1-2" />
    {/* String */}
    <path d="M12 16c0 3-2 5-2 6" />
    {/* Reflection */}
    <path d="M14 5a4 4 0 0 0-4 4" />
  </svg>
);

import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";

export function BalloonBuilderTrigger() {
  const [placeholderUrl, setPlaceholderUrl] = useState<string | null>(null);

  useEffect(() => {
    getDoc(doc(db, "settings", "balloons")).then(snap => {
      if(snap.exists()) setPlaceholderUrl(snap.data().placeholderUrl || null);
    });
  }, []);

  return (
    <Link href="/baloes" className="block h-full">
      <div className="relative w-full h-full min-h-[180px] rounded-3xl overflow-hidden shadow-sm cursor-pointer group transition-all hover:shadow-xl hover:scale-[1.02] border border-slate-200 bg-slate-50">
        <div aria-hidden="true" className="absolute top-[-30%] right-[-10%] w-60 h-60 bg-[#FDECEC] rounded-full opacity-50 blur-3xl animate-pulse group-hover:bg-[#FDECEC] transition-colors" />
        <div aria-hidden="true" className="absolute bottom-[-20%] left-[-10%] w-40 h-40 bg-[#FDECEC] rounded-full opacity-40 blur-2xl group-hover:bg-[#FDECEC] transition-colors" />

        <div className="relative z-10 h-full p-8 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 bg-white/80 backdrop-blur-sm px-3 py-1 rounded-full text-slate-600 text-xs font-bold border border-white/50 shadow-sm mb-3">
              <Sparkles aria-hidden="true" size={12} className="text-[#E3141E]" />
              <span>Personalize</span>
            </div>

            <h3 className="text-2xl font-bold text-slate-900 leading-tight">
              Balões <br /> Personalizados
            </h3>

            <p className="text-slate-500 text-sm mt-2 max-w-[220px] leading-relaxed">
              Bubble, Metalizado e Látex.
              <br /> Do seu jeito.
            </p>
          </div>

          <div className="flex items-center gap-2 mt-4 group-hover:translate-x-2 transition-transform">
            <span className="text-slate-900 font-bold underline decoration-2 underline-offset-4 decoration-slate-300 group-hover:decoration-[#E3141E] transition-all">
              Montar Agora
            </span>
          </div>
        </div>

        <div aria-hidden="true" className="absolute top-1/2 -translate-y-1/2 right-6 text-slate-200 group-hover:text-[#E3141E]/50 transition-colors rotate-12 flex items-center justify-center">
          {placeholderUrl ? (
            <div className="relative w-[120px] h-[120px] drop-shadow-xl">
              <SafeImage
                src={placeholderUrl}
                alt="Balões"
                name="Balões"
                fill
                sizes="120px"
                className="object-contain"
              />
            </div>
          ) : (
            <BalloonIcon className="w-[100px] h-[100px]" />
          )}
        </div>
      </div>
    </Link>
  );
}
