"use client";

import { useEffect, useState, type FormEvent } from "react";
import { doc, onSnapshot, runTransaction } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { toast } from "sonner";
import { db, storage } from "@/lib/firebase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SafeImage } from "@/components/ui/SafeImage";
import { RIBBON_SUBCATEGORIES } from "@/lib/ribbonSubcategory";
import {
  MAX_USAGE_PHOTOS,
  readRibbonUsagePhotos,
  RIBBON_USAGE_PHOTOS_DOC,
  type RibbonUsagePhoto,
} from "@/lib/ribbonUsagePhotos";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

const photosDoc = () => doc(db, "settings", RIBBON_USAGE_PHOTOS_DOC);

export function RibbonUsageGallery() {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-xl border bg-white p-4">
      <Button type="button" variant="outline" className="min-h-11" aria-expanded={open} onClick={() => setOpen(!open)}>
        Fotos de uso
      </Button>
      {open && <GalleryEditor />}
    </section>
  );
}

function GalleryEditor() {
  const [photos, setPhotos] = useState<RibbonUsagePhoto[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => onSnapshot(
    photosDoc(),
    (snapshot) => {
      setPhotos(readRibbonUsagePhotos(snapshot.data()?.photos));
      setLoadError(false);
    },
    () => setLoadError(true),
  ), []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || loadError || photos === null || photos.length >= MAX_USAGE_PHOTOS) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const fileControl = form.elements.namedItem("file");
    const file = fileControl instanceof HTMLInputElement ? fileControl.files?.[0] : undefined;
    const description = String(values.get("description") ?? "").trim();
    const finish = String(values.get("finish") ?? "");
    const colors = [...new Set(String(values.get("colors") ?? "").split(",").map((color) => color.trim()).filter(Boolean))];
    if (!(file instanceof File) || !PHOTO_TYPES.includes(file.type) || file.size === 0 || file.size > 8 * 1024 * 1024) {
      toast.error("Escolha uma imagem JPEG, PNG, WebP ou AVIF de até 8 MB.");
      return;
    }
    if (!description) {
      toast.error("Descreva brevemente o que aparece na foto.");
      return;
    }

    setSaving(true);
    try {
      const id = crypto.randomUUID();
      const image = await uploadBytes(ref(storage, `usage/${id}`), file);
      const url = await getDownloadURL(image.ref);
      const target = photosDoc();
      await runTransaction(db, async (transaction) => {
        const existing = readRibbonUsagePhotos((await transaction.get(target)).data()?.photos);
        if (existing.length >= MAX_USAGE_PHOTOS) throw new Error("Galeria cheia");
        transaction.set(target, { photos: [...existing, { id, url, description, finish, colors }] });
      });
      form.reset();
      toast.success("Foto publicada na galeria.");
    } catch (error) {
      console.error("Erro ao publicar foto de uso:", error);
      toast.error("Não foi possível publicar a foto. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    if (saving) return;
    setSaving(true);
    try {
      const target = photosDoc();
      await runTransaction(db, async (transaction) => {
        const existing = readRibbonUsagePhotos((await transaction.get(target)).data()?.photos);
        transaction.set(target, { photos: existing.filter((photo) => photo.id !== id) });
      });
      toast.success("Foto removida da galeria.");
    } catch (error) {
      console.error("Erro ao remover foto de uso:", error);
      toast.error("Não foi possível remover a foto. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  if (loadError) return <p role="alert" className="mt-3 text-sm">Não foi possível carregar as fotos. Feche a galeria e abra de novo.</p>;
  if (photos === null) return <p role="status" className="mt-3 text-sm">Carregando fotos…</p>;

  return (
    <div className="mt-4 space-y-4">
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">
          Foto de uso da Mix
          <Input type="file" name="file" accept={PHOTO_TYPES.join(",")} required className="min-h-11" />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Descrição da foto
          <Input name="description" required maxLength={140} className="min-h-11" />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Acabamento
          <select name="finish" className="min-h-11 rounded-md border px-2">
            <option value="">Sem acabamento marcado</option>
            {RIBBON_SUBCATEGORIES.map((finish) => <option key={finish}>{finish}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Cores separadas por vírgulas
          <Input name="colors" maxLength={150} className="min-h-11" />
        </label>
        <Button type="submit" className="min-h-11 sm:col-span-2" aria-busy={saving} disabled={saving || photos.length >= MAX_USAGE_PHOTOS}>
          {saving ? "Salvando…" : "Publicar foto"}
        </Button>
        {saving && <span role="status" className="sr-only">Salvando…</span>}
      </form>
      {photos.length >= MAX_USAGE_PHOTOS && <p className="text-sm">A galeria está cheia. Remova uma foto para adicionar outra.</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {photos.map((photo) => (
          <li key={photo.id} className="flex items-center gap-3 rounded-lg border p-2">
            <div className="relative size-14 shrink-0 overflow-hidden rounded-md">
              <SafeImage src={photo.url} alt="" name="RIBBON" fill sizes="56px" className="object-cover" />
            </div>
            <div className="min-w-0 flex-1 break-words text-sm">
              <p className="font-semibold">{photo.description}</p>
              <p>{[photo.finish, ...photo.colors].filter(Boolean).join(" · ")}</p>
            </div>
            <Button type="button" variant="outline" className="min-h-11" aria-label={`Remover foto: ${photo.description}`} aria-busy={saving} disabled={saving} onClick={() => void remove(photo.id)}>
              Remover
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
