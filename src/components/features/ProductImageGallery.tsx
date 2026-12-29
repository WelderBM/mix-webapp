"use client";

import { useMemo, useRef, useState } from "react";
import { ProductImage } from "@/types/product";
import { SafeImage } from "@/components/ui/SafeImage";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { Expand, ChevronLeft, ChevronRight, Package } from "lucide-react";

interface ProductImageGalleryProps {
  images: ProductImage[];
  productName: string;
  selectedImageUrl: string | null;
  onSelectImage: (url: string) => void;
  coverImageId?: string;
  showError?: boolean;
  imageLabel?: string | null;
}

export function ProductImageGallery({
  images,
  productName,
  selectedImageUrl,
  onSelectImage,
  coverImageId,
  showError,
  imageLabel,
}: ProductImageGalleryProps) {
  const [isZooming, setIsZooming] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState("50% 50%");
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Capa sempre primeiro no carrossel/miniaturas — sem isso, a posição da
  // capa fica só o que a ordem de upload no array já tinha por acaso, então
  // marcar uma imagem do meio/fim como capa não a trazia pro início visual.
  const sortedImages = useMemo(() => {
    const coverIdx = images.findIndex((img) => img.id === coverImageId);
    if (coverIdx <= 0) return images;
    return [
      images[coverIdx],
      ...images.slice(0, coverIdx),
      ...images.slice(coverIdx + 1),
    ];
  }, [images, coverImageId]);

  const currentIndex = Math.max(
    0,
    sortedImages.findIndex((img) => img.url === selectedImageUrl)
  );

  // Passagem entre imagens (setas, thumbnails e tela cheia chamam a mesma
  // função, que por sua vez chama onSelectImage — a ligação com
  // variação/rótulo fica toda no componente pai, aqui é só navegação.
  const goToIndex = (index: number) => {
    if (sortedImages.length === 0) return;
    const clamped = (index + sortedImages.length) % sortedImages.length;
    onSelectImage(sortedImages[clamped].url);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setZoomOrigin(`${x}% ${y}%`);
  };

  return (
    <div className="flex flex-col">
      {/* IMAGEM PRINCIPAL — zoom no cursor + abre tela cheia ao clicar */}
      <div
        ref={containerRef}
        className="relative min-h-[400px] flex-1 overflow-hidden bg-slate-100 group cursor-zoom-in"
        onMouseMove={handleMouseMove}
        onMouseEnter={() => setIsZooming(true)}
        onMouseLeave={() => setIsZooming(false)}
        onClick={() => selectedImageUrl && setFullscreenOpen(true)}
      >
        {selectedImageUrl ? (
          <SafeImage
            src={selectedImageUrl}
            alt={imageLabel || productName}
            name={productName}
            fill
            sizes="(min-width: 1024px) 50vw, 100vw"
            // É o LCP da página de produto: carrega já, sem esperar o lazy
            // (aviso do Next no teste de 09/11; doc do Next 16 recomenda isto
            // em vez de `preload`).
            loading="eager"
            fetchPriority="high"
            className="object-cover transition-transform duration-150 ease-out pointer-events-none"
            style={{
              transform: isZooming ? "scale(2)" : "scale(1)",
              transformOrigin: zoomOrigin,
            }}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-slate-300">
            <Package size={80} />
          </div>
        )}

        {imageLabel && (
          <div className="absolute bottom-4 left-4 bg-black/70 text-white px-3 py-1 rounded-full text-sm backdrop-blur-sm pointer-events-none">
            {imageLabel}
          </div>
        )}

        {selectedImageUrl && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFullscreenOpen(true);
            }}
            className="absolute top-3 right-3 bg-black/50 hover:bg-black/70 text-white p-2 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
            aria-label="Ver em tela cheia"
            title="Ver em tela cheia"
          >
            <Expand aria-hidden="true" size={18} />
          </button>
        )}

        {sortedImages.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goToIndex(currentIndex - 1);
              }}
              className="absolute left-2 top-1/2 -translate-y-1/2 bg-black/40 hover:bg-black/60 text-white p-1.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
              aria-label="Imagem anterior"
              title="Imagem anterior"
            >
              <ChevronLeft aria-hidden="true" size={18} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goToIndex(currentIndex + 1);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-black/40 hover:bg-black/60 text-white p-1.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
              aria-label="Próxima imagem"
              title="Próxima imagem"
            >
              <ChevronRight aria-hidden="true" size={18} />
            </button>
          </>
        )}
      </div>

      {/* THUMBNAILS */}
      {sortedImages.length > 1 && (
        <div
          className={cn(
            "flex gap-2 p-4 overflow-x-auto border-t items-center transition-all duration-300",
            showError
              ? "bg-red-50 border-red-200 animate-pulse ring-2 ring-red-100 ring-inset"
              : "bg-white"
          )}
        >
          {sortedImages.map((img, index) => {
            const isCover = coverImageId === img.id;
            return (
              <div key={img.id} className="flex items-center">
                <button
                  type="button"
                  onClick={() => onSelectImage(img.url)}
                  className={cn(
                    "relative w-20 h-20 shrink-0 rounded-lg overflow-hidden border-2 transition-all",
                    selectedImageUrl === img.url
                      ? "border-brand ring-2 ring-brand-soft scale-105 z-10"
                      : "border-slate-100 opacity-70 hover:opacity-100",
                    isCover && "grayscale-[0.3]"
                  )}
                >
                  <SafeImage
                    src={img.url}
                    alt={img.label || productName}
                    fill
                    sizes="80px"
                    className="object-cover"
                  />
                  {isCover && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/10">
                      <span className="text-[10px] bg-black/60 text-white px-1 rounded-sm backdrop-blur-sm">
                        Capa
                      </span>
                    </div>
                  )}
                </button>
                {isCover && index === 0 && (
                  <div className="w-px h-12 bg-slate-200 mx-2 shrink-0" />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TELA CHEIA — mesmo carrossel, mesma função de seleção */}
      <Dialog open={fullscreenOpen} onOpenChange={setFullscreenOpen}>
        <DialogContent
          className="max-w-[95vw] sm:max-w-5xl w-full h-[90vh] sm:h-[90vh] p-0 sm:p-0 bg-black sm:bg-black border-none sm:border-none rounded-lg overflow-hidden text-white sm:text-white"
          onInteractOutside={() => setFullscreenOpen(false)}
        >
          <DialogTitle className="sr-only">
            {productName}
            {imageLabel ? ` — ${imageLabel}` : ""}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Visualização em tela cheia das imagens do produto.
          </DialogDescription>
          <div className="relative w-full h-full flex items-center justify-center">
            {selectedImageUrl && (
              <SafeImage
                src={selectedImageUrl}
                alt={imageLabel || productName}
                name={productName}
                fill
                sizes="(min-width: 640px) 1024px, 95vw"
                className="object-contain"
              />
            )}
            {sortedImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => goToIndex(currentIndex - 1)}
                  className="absolute left-4 top-1/2 -translate-y-1/2 bg-white/10 hover:bg-white/20 text-white p-3 rounded-full"
                  aria-label="Imagem anterior"
                  title="Imagem anterior"
                >
                  <ChevronLeft aria-hidden="true" size={24} />
                </button>
                <button
                  type="button"
                  onClick={() => goToIndex(currentIndex + 1)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 bg-white/10 hover:bg-white/20 text-white p-3 rounded-full"
                  aria-label="Próxima imagem"
                  title="Próxima imagem"
                >
                  <ChevronRight aria-hidden="true" size={24} />
                </button>
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1.5">
                  {sortedImages.map((img, index) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => onSelectImage(img.url)}
                      className={cn(
                        "w-2 h-2 rounded-full transition-all",
                        img.url === selectedImageUrl
                          ? "bg-white w-5"
                          : "bg-white/40 hover:bg-white/60"
                      )}
                      aria-label={`Ver imagem ${index + 1} de ${sortedImages.length}${img.label ? ` — ${img.label}` : ""}`}
                      title={img.label || undefined}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
