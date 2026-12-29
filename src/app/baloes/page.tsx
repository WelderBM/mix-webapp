"use client";

import { Suspense } from "react";
import { BalloonBuilder } from "@/components/features/BalloonBuilder";
import { CustomBalloonShelf } from "@/components/features/CustomBalloonShelf";
import { StoreHeader } from "@/components/layout/StoreHeader";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

function BaloesPageFallback() {
  return (
    <div role="status" className="min-h-screen bg-slate-50">
      <span className="sr-only">Carregando página de balões…</span>
    </div>
  );
}

export default function BaloesPage() {
  return (
    <Suspense fallback={<BaloesPageFallback />}>
      <main className="min-h-screen bg-slate-50 pb-20">
        <StoreHeader compact />

        {/* Container Principal ajustado igual à página de Fitas */}
        <div className="max-w-6xl mx-auto px-0 sm:px-4 mt-2 md:-mt-4 relative z-10">
          <div className="bg-white sm:rounded-3xl shadow-sm border-t sm:border border-slate-100 overflow-hidden min-h-[600px]">
            {/* Header da Página igual Fitas */}
            <div className="p-6 sm:p-8 border-b bg-[#FDECEC]">
              <div className="flex items-center gap-2 mb-2">
                <Button
                  asChild
                  variant="ghost"
                  size="icon"
                  className="size-11 -ml-3 text-slate-500 md:hidden"
                >
                  <Link href="/" aria-label="Voltar para a loja">
                    <ArrowLeft size={18} />
                  </Link>
                </Button>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-800">
                  Orçamento de{" "}
                  <span className="whitespace-nowrap">Balões 🎈</span>
                </h1>
              </div>
              <p className="text-sm sm:text-base text-slate-600 max-w-2xl">
                Personalize seus balões do seu jeito! Escolha entre diversos
                tamanhos, formatos e acabamentos. Adicione ao carrinho para
                solicitar seu orçamento.
              </p>
            </div>

            <div className="p-4 sm:p-8">
              <BalloonBuilder />
            </div>

            <CustomBalloonShelf />
          </div>

          {/* Info Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-center mt-8 px-4 sm:px-0">
            <div className="bg-[#FDECEC] p-6 rounded-2xl border border-[#E3141E]/20">
              <h3 className="font-bold text-[#6B0F1A] mb-2">Diversidade</h3>
              <p className="text-sm text-slate-600">
                De 5" a 39", formatos variados e acabamentos exclusivos.
              </p>
            </div>
            <div className="bg-[#FDECEC] p-6 rounded-2xl border border-[#E3141E]/20">
              <h3 className="font-bold text-[#6B0F1A] mb-2">Qualidade</h3>
              <p className="text-sm text-slate-600">
                Trabalhamos apenas com as melhores marcas do mercado.
              </p>
            </div>
            <div className="bg-[#FDECEC] p-6 rounded-2xl border border-[#E3141E]/20">
              <h3 className="font-bold text-[#6B0F1A] mb-2">Personalização</h3>
              <p className="text-sm text-slate-600">
                Crie arranjos únicos que combinam com sua festa.
              </p>
            </div>
          </div>
        </div>
      </main>
    </Suspense>
  );
}
