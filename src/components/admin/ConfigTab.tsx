"use client";

import { Dispatch, SetStateAction } from "react";
import { StoreSettings } from "@/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { DEFAULT_IMPORT_PERIOD_DAYS } from "@/lib/noturnoImport";
import { DEFAULT_STOCK_FRESH_DAYS } from "@/lib/stockFreshness";
import { DEFAULT_TRANSITION_TEXT } from "@/lib/transitionBanner";

interface ConfigTabProps {
  settings: StoreSettings;
  setSettings: Dispatch<SetStateAction<StoreSettings>>;
}

export function ConfigTab({ settings, setSettings }: ConfigTabProps) {
  return (
    <div className="space-y-4">
      <div className="bg-white p-6 rounded-xl shadow-sm space-y-6">
        <div>
          <h2 className="text-lg font-bold text-slate-800">
            Configurações Gerais
          </h2>
          <p className="text-sm text-slate-500">
            Ajuste informações gerais da loja.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <Label htmlFor="store-name">Nome da Loja</Label>
            <Input
              id="store-name"
              value={settings.storeName}
              onChange={(e) =>
                setSettings({ ...settings, storeName: e.target.value })
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="whatsapp-number">Número do WhatsApp (Admin)</Label>
            <Input
              id="whatsapp-number"
              value={settings.whatsappNumber}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  whatsappNumber: e.target.value,
                })
              }
              placeholder="55999999999"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="whatsapp-group-link">
              Link do Grupo WhatsApp (Pós-Venda)
            </Label>
            <div className="flex gap-2">
              <Input
                id="whatsapp-group-link"
                value={settings.whatsappGroupLink || ""}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    whatsappGroupLink: e.target.value,
                  })
                }
                placeholder="https://chat.whatsapp.com/..."
              />
              <Button
                aria-label="Testar link do grupo WhatsApp"
                variant="secondary"
                onClick={() =>
                  window.open(settings.whatsappGroupLink, "_blank")
                }
                disabled={!settings.whatsappGroupLink}
              >
                Testar
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              Este link será exibido no modal de agradecimento após a compra.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="noturno-period">
              Lembrar de importar o Excel do Noturno a cada (dias)
            </Label>
            <Input
              id="noturno-period"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              placeholder={String(DEFAULT_IMPORT_PERIOD_DAYS)}
              value={settings.noturnoImport?.periodDays ?? ""}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                // Vazio vira {} (não `undefined`): o Firestore recusa campo
                // undefined no setDoc do "Salvar Configurações".
                setSettings({
                  ...settings,
                  noturnoImport: Number.isFinite(n) && n >= 1 ? { periodDays: n } : {},
                });
              }}
            />
            <p className="text-xs text-slate-600">
              O aviso no topo do painel some quando um Excel é importado e volta
              depois desse prazo. Vazio = {DEFAULT_IMPORT_PERIOD_DAYS} dias.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="stock-fresh-days">
              A loja diz &quot;estoque conferido&quot; por até (dias)
            </Label>
            <Input
              id="stock-fresh-days"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              placeholder={String(DEFAULT_STOCK_FRESH_DAYS)}
              value={settings.stockFreshDays ?? ""}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                // Vazio tira o campo (o Firestore recusa undefined).
                const { stockFreshDays: _old, ...rest } = settings;
                setSettings(
                  Number.isFinite(n) && n >= 1 ? { ...rest, stockFreshDays: n } : rest
                );
              }}
            />
            <p className="text-xs text-slate-600">
              Contado da última importação do Excel. Depois desse prazo, a página
              do produto só oferece confirmar no WhatsApp. Vazio ={" "}
              {DEFAULT_STOCK_FRESH_DAYS} dias.
            </p>
          </div>
          {/* Faixa "site em transição" (#476). Campos vazios saem do objeto:
              o Firestore recusa undefined no "Salvar Configurações". */}
          <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3 md:col-span-2">
            <legend className="px-1 text-sm font-medium text-slate-800">
              Aviso &quot;site em transição&quot; no topo da loja
            </legend>
            <label htmlFor="transition-enabled" className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                id="transition-enabled"
                type="checkbox"
                className="size-5 accent-brand-secondary"
                checked={settings.transitionBanner?.enabled === true}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    transitionBanner: { ...settings.transitionBanner, enabled: e.target.checked },
                  })
                }
              />
              <span className="text-sm text-slate-800">Mostrar o aviso em todas as páginas da loja</span>
            </label>
            <div className="space-y-1">
              <Label htmlFor="transition-text">Texto (vazio = texto padrão)</Label>
              <textarea
                id="transition-text"
                rows={3}
                placeholder={DEFAULT_TRANSITION_TEXT}
                value={settings.transitionBanner?.text ?? ""}
                onChange={(e) => {
                  const { text: _t, ...rest } = settings.transitionBanner ?? {};
                  const v = e.target.value;
                  setSettings({ ...settings, transitionBanner: v ? { ...rest, text: v } : rest });
                }}
                className="w-full rounded-md border border-slate-300 p-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="transition-until">Mostrar até (opcional)</Label>
              <Input
                id="transition-until"
                type="date"
                value={settings.transitionBanner?.until ?? ""}
                onChange={(e) => {
                  const { until: _u, ...rest } = settings.transitionBanner ?? {};
                  const v = e.target.value;
                  setSettings({ ...settings, transitionBanner: v ? { ...rest, until: v } : rest });
                }}
              />
              <p className="text-xs text-slate-600">
                Depois desse dia o aviso some sozinho. A cliente pode fechar, e ele
                não volta durante a visita.
              </p>
            </div>
          </fieldset>
        </div>
      </div>
    </div>
  );
}
