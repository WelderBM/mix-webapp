"use client";

import { Suspense, useEffect, useState, useMemo } from "react";
import {
  collection,
  doc,
  onSnapshot,
  query,
  orderBy,
  setDoc,
} from "firebase/firestore";
import { signOut, User } from "firebase/auth";
import { auth, db } from "@/lib/firebase";
import { useSearchParams } from "next/navigation";
import { Product, StoreSettings } from "@/types";
import { BalloonConfig } from "@/types/balloon";
import { Category } from "@/types/category";
import { Tag } from "@/types/tag";
import { useGlobalSettings } from "@/providers/ThemeProvider";
import { useSearchParamsPatch } from "@/hooks/useSearchParamsPatch";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import {
  LogOut,
  Package,
  FileSpreadsheet,
  ClipboardList,
  Save,
  Eye,
  Database,
  MoreHorizontal,
  Loader2,
  Settings2,
} from "lucide-react";
import { ProductFormDialog } from "@/components/admin/ProductFormDialog";
import { AdminNav } from "@/components/admin/AdminNav";
import Link from "next/link";
import { SuperAdminZone } from "@/components/admin/SuperAdminZone";
import {
  useSystemToolsUnlocked,
  SystemPasswordPrompt,
} from "@/components/admin/SystemPasswordGate";

import { OrdersTab } from "@/components/admin/OrdersTab";
import { AdminAuthGate } from "@/components/admin/AdminAuthGate";
import { NaturaTab } from "@/components/admin/NaturaTab";
import { ProductsTab } from "@/components/admin/ProductsTab";
import { SectionsTab } from "@/components/admin/SectionsTab";
import { BalloonsTab } from "@/components/admin/BalloonsTab";
import { nextProductsLoadStatus, type ProductsLoadStatus } from "@/lib/balloonSizePlan";
import { RibbonsTab } from "@/components/admin/RibbonsTab";
import { ConfigTab } from "@/components/admin/ConfigTab";
import { NoturnoImportBanner } from "@/components/admin/NoturnoImportBanner";
import { useDraftPersistence } from "@/hooks/useDraftPersistence";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

// Mapeia a aba interna de Estoque pro valor de `?aba=` na URL e vice-versa.
const ABA_TO_TAB: Record<string, string> = {
  produtos: "products",
  vitrine: "sections",
  baloes: "balloons",
  fitas: "ribbons",
  config: "config",
};
const TAB_TO_ABA: Record<string, string | undefined> = {
  products: undefined, // default, omitido da URL
  sections: "vitrine",
  balloons: "baloes",
  ribbons: "fitas",
  config: "config",
};

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          className="h-screen flex flex-col items-center justify-center gap-2 bg-slate-100"
        >
          <Loader2 aria-hidden="true" className="animate-spin text-purple-600 w-8 h-8" />
          <span>Carregando o painel…</span>
        </div>
      }
    >
      {/* Controle de acesso isolado em AdminAuthGate (alto risco no gate de
          revisão); esta tela é área comum de trabalho. */}
      <AdminAuthGate>
        {(user) => <AdminPageContent currentUser={user} />}
      </AdminAuthGate>
    </Suspense>
  );
}

function AdminPageContent({ currentUser }: { currentUser: User }) {
  const searchParams = useSearchParams();
  const patchParams = useSearchParamsPatch();
  const [confirmLogout, setConfirmLogout] = useState(false);
  // Lançamentos com rascunho NESTE aparelho (#233): avisados antes de sair.
  const [draftsOnDevice, setDraftsOnDevice] = useState(0);

  async function askLogout() {
    try {
      const { draftIds } = await import("@/lib/intake/draft");
      setDraftsOnDevice((await draftIds()).length);
    } catch {
      setDraftsOnDevice(0);
    }
    setConfirmLogout(true);
  }
  // Defaults to orders since user emphasized it — `?view=estoque` abre direto em Gerenciar Estoque.
  const [viewMode, setViewMode] = useState<"orders" | "inventory">(() =>
    searchParams.get("view") === "estoque" ? "inventory" : "orders"
  );
  const [inventoryTab, setInventoryTab] = useState(
    () => ABA_TO_TAB[searchParams.get("aba") || ""] || "products"
  );

  const handleViewModeChange = (mode: "orders" | "inventory") => {
    setViewMode(mode);
    patchParams({
      view: mode === "inventory" ? "estoque" : undefined,
      aba: undefined,
      status: undefined,
      pedido: undefined,
      produto: undefined,
      page: undefined,
      nome: undefined,
      tipo: undefined,
      categorias: undefined,
    });
  };

  const handleInventoryTabChange = (value: string) => {
    setInventoryTab(value);
    patchParams({
      aba: TAB_TO_ABA[value],
      nome: undefined,
      tipo: undefined,
      categorias: undefined,
    });
  };

  const [allProducts, setAllProducts] = useState<Product[]>([]);
  // Prontidão da lista para a migração dos balões (#603): "ready" só com
  // confirmação do servidor; cache (parcial) fica "loading"; erro do listener
  // bloqueia a gravação até recarregar.
  const [allProductsStatus, setAllProductsStatus] = useState<ProductsLoadStatus>("loading");

  const [settings, setSettings] = useState<StoreSettings>({
    id: "general",
    storeName: "Mix Novidades",
    whatsappNumber: "",
    theme: { primaryColor: "#0f172a", activeTheme: "default" },
    filters: { activeCategories: [], categoryOrder: [] },
    homeSections: [],
  });

  const [balloonConfig, setBalloonConfig] = useState<BalloonConfig>({
    types: [],
    allColors: [],
  });

  // Rascunho local das abas Configurações/Balões (Addendum 4, Parte B,
  // Fatia 2). `settings`/`balloonConfig` são sincronizados ao vivo via
  // onSnapshot — só liga o auto-save (e só checa rascunho existente)
  // depois que a primeira leitura real do Firestore chegar pros dois, pra
  // não gravar/restaurar em cima dos valores padrão hardcoded acima.
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [balloonsLoaded, setBalloonsLoaded] = useState(false);
  const [configDraftEnabled, setConfigDraftEnabled] = useState(false);
  // Memoizado pra só trocar de referência quando `settings`/`balloonConfig`
  // de fato mudam — sem isso, qualquer re-render do admin (há muitos,
  // vindos de estado sem relação nenhuma com essas duas abas) recriava o
  // objeto e o hook achava que era uma edição nova.
  const configDraftValue = useMemo(
    () => ({ settings, balloonConfig }),
    [settings, balloonConfig]
  );
  const { restoreDraft: restoreConfigDraft, clearDraft: clearConfigDraft } =
    useDraftPersistence("admin-config", configDraftValue, {
      enabled: configDraftEnabled,
    });
  const [pendingConfigDraft, setPendingConfigDraft] = useState<{
    settings: StoreSettings;
    balloonConfig: BalloonConfig;
  } | null>(null);

  // Modal único de produto (compartilhado entre as abas Produtos e Fitas)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const openProductModal = (product: Product | null) => {
    setEditingProduct(product);
    setIsModalOpen(true);
  };

  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);

  // System Tools Modal
  const [isSysToolsOpen, setIsSysToolsOpen] = useState(false);
  const { unlocked: systemUnlocked, unlock: unlockSystem } =
    useSystemToolsUnlocked();
  const [showSystemPasswordPrompt, setShowSystemPasswordPrompt] =
    useState(false);


  useEffect(() => {
    if (!currentUser) return;

    // Buscar Produtos
    const unsubProd = onSnapshot(
      query(collection(db, "products"), orderBy("name")),
      // Metadados ligados para saber quando a lista veio do servidor: o
      // primeiro snapshot pode sair do cache com só parte dos produtos e a
      // confirmação do servidor pode chegar sem nenhuma mudança de documento.
      { includeMetadataChanges: true },
      (s) => {
        // Mudança só de metadados não troca a lista (mesmo comportamento de antes).
        if (s.docChanges().length > 0) {
          setAllProducts(
            s.docs.map((d) => ({ id: d.id, ...d.data() } as Product))
          );
        }
        // Cache ou escrita local pendente: ainda não é a lista do servidor.
        setAllProductsStatus((prev) => nextProductsLoadStatus(prev, s.metadata));
      },
      (err) => {
        console.error(err);
        setAllProductsStatus("error");
      }
    );

    // settings/general é lido pelo ThemeProvider (aplica o tema em toda a
    // loja) — reaproveitado via useGlobalSettings logo abaixo em vez de
    // abrir um segundo onSnapshot redundante no mesmo documento aqui.

    // Buscar Configurações de Balões
    const unsubBall = onSnapshot(doc(db, "settings", "balloons"), (s) => {
      if (s.exists()) setBalloonConfig(s.data() as BalloonConfig);
      setBalloonsLoaded(true);
    });

    // Buscar Categorias/Subcategorias
    const unsubCat = onSnapshot(
      query(collection(db, "categories"), orderBy("order")),
      (s) =>
        setCategories(s.docs.map((d) => ({ id: d.id, ...d.data() } as Category)))
    );

    // Buscar Tags (catálogo gerenciado, issue #68) — mesmo padrão de
    // categorias, sem `subcategories`.
    const unsubTags = onSnapshot(
      query(collection(db, "tags"), orderBy("order")),
      (s) => setTags(s.docs.map((d) => ({ id: d.id, ...d.data() } as Tag)))
    );

    return () => {
      unsubProd();

      unsubBall();
      unsubCat();
      unsubTags();
    };
  }, [currentUser]);

  // Sincroniza o `settings` local a partir do contexto global (ThemeProvider
  // já escuta settings/general pra aplicar o tema — reaproveitado aqui em
  // vez de abrir um segundo onSnapshot redundante no mesmo documento) e
  // marca settingsLoaded assim que a primeira leitura real chegar, pro
  // efeito de rascunho abaixo saber quando não são mais só os valores
  // padrão hardcoded.
  const globalSettings = useGlobalSettings();
  useEffect(() => {
    if (globalSettings) {
      setSettings(globalSettings);
      setSettingsLoaded(true);
    }
  }, [globalSettings]);

  // Checa rascunho de Configurações/Balões uma única vez, assim que a
  // primeira leitura real do Firestore chegar pros dois (settingsLoaded +
  // balloonsLoaded) — antes disso `settings`/`balloonConfig` ainda são só
  // os valores padrão hardcoded, não faz sentido oferecer restaurar nada.
  useEffect(() => {
    if (!settingsLoaded || !balloonsLoaded || configDraftEnabled) return;
    const draft = restoreConfigDraft();
    if (draft) {
      setPendingConfigDraft(draft);
    } else {
      setConfigDraftEnabled(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsLoaded, balloonsLoaded]);

  const handleRestoreConfigDraft = () => {
    if (pendingConfigDraft) {
      setSettings(pendingConfigDraft.settings);
      setBalloonConfig(pendingConfigDraft.balloonConfig);
    }
    setPendingConfigDraft(null);
    setConfigDraftEnabled(true);
  };

  const handleDiscardConfigDraft = () => {
    clearConfigDraft();
    setPendingConfigDraft(null);
    setConfigDraftEnabled(true);
  };

  const uniqueCategories = useMemo(
    () =>
      Array.from(
        new Set(allProducts.map((p) => p.category).filter(Boolean))
      ).sort(),
    [allProducts]
  );

  const saveAllSettings = async () => {
    // Guard contra condição de corrida (issue #166): `settings`/`balloonConfig`
    // começam como um objeto DEFAULT hardcoded (homeSections: [] incluso) até
    // o onSnapshot de settings/general|balloons entregar a primeira leitura
    // real. `setDoc` aqui embaixo é sem merge — salvar antes disso sobrescreve
    // o doc inteiro no Firestore com o default, apagando homeSections/config
    // real em silêncio. Já aconteceu de verdade em staging (reproduzido
    // 04/08/2026). O botão já fica desabilitado nesse estado (ver JSX), este
    // guard cobre qualquer outro caminho de chamada.
    if (!settingsLoaded || !balloonsLoaded) {
      toast.error(
        "Configurações ainda carregando — aguarde um instante antes de salvar."
      );
      return;
    }

    try {
      await Promise.all([
        setDoc(doc(db, "settings", "general"), settings),
        setDoc(doc(db, "settings", "balloons"), balloonConfig),
      ]);
      clearConfigDraft();
      toast.success("Salvo com sucesso!");
    } catch (e) {
      toast.error("Erro ao salvar.");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-4 md:space-y-6">
        {/* Só depois da leitura real: antes disso `settings` ainda não tem o
            período salvo e o aviso piscaria com o padrão (revisão do #428). */}
        {settingsLoaded && (
          <NoturnoImportBanner periodDays={settings.noturnoImport?.periodDays} />
        )}
        {/* HEADER */}
        <div className="flex flex-col md:flex-row justify-between items-center bg-white p-4 md:p-6 rounded-xl shadow-sm gap-3 md:gap-4">
          <div>
            {/* Mesmo padrão de título/subtítulo de /admin/lancamento (#409). */}
            <h1 className="text-xl font-bold text-slate-800 md:text-2xl">Painel Mix Novidades</h1>
            <p className="text-sm text-slate-600">Gestão simplificada</p>
          </div>
          <div className="flex gap-2 flex-wrap justify-center md:justify-end">
            {/* Tarefa principal das atendentes (#235): à vista, não no menu ⋯. */}
            {/* Button asChild, não <Link><Button>: o link inline em volta do
                botão media quase 0px no axe (target-size, #357). */}
            <Button
              asChild
              className="h-11 w-auto flex-1 gap-2 bg-purple-600 text-sm hover:bg-purple-700 md:flex-none"
            >
              <Link href="/admin/lancamento">
                <ClipboardList size={18} /> Lançar produtos
              </Link>
            </Button>
            {/* Salvar só onde há o que salvar (#242): em Pedidos/Produtos
                ele não grava nada e confundia as atendentes. */}
            {viewMode === "inventory" &&
              ["config", "sections", "balloons", "ribbons"].includes(inventoryTab) && (
            <Button
              onClick={saveAllSettings}
              disabled={!settingsLoaded || !balloonsLoaded}
              title={
                !settingsLoaded || !balloonsLoaded
                  ? "Carregando configurações atuais — aguarde antes de salvar"
                  : undefined
              }
              className="h-11 bg-green-700 hover:bg-green-800 text-white gap-2 flex-1 md:flex-none disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {!settingsLoaded || !balloonsLoaded ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <Save size={18} />
              )}
              Salvar Configurações
            </Button>
            )}
            <Button asChild variant="outline" className="h-11 flex-1 md:flex-none">
              <Link href="/">
                <Eye size={18} className="mr-2" /> Ver Loja
              </Link>
            </Button>
            <Button
              onClick={askLogout}
              variant="ghost"
              className="h-11 gap-2"
            >
              <LogOut size={16} /> Sair
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  aria-label="Mais opções"
                  // slate-400 ficava quase invisível (2,6:1; ícone pede 3:1) — #384
                  className="h-11 gap-1.5 px-2.5 has-[>svg]:px-2.5 text-slate-600 sm:gap-2 sm:px-3 sm:has-[>svg]:px-3"
                >
                  <MoreHorizontal size={18} aria-hidden="true" />
                  <span>
                    Mais<span className="hidden sm:inline"> opções</span>
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <Link href="/admin/batch-import" className="gap-2 cursor-pointer">
                    <Package size={14} /> Importação em Lote (Fitas)
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/lancamento/importar" className="gap-2 cursor-pointer">
                    <FileSpreadsheet size={14} /> Importar do Noturno
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    systemUnlocked
                      ? setIsSysToolsOpen(true)
                      : setShowSystemPasswordPrompt(true)
                  }
                  className="text-red-600 gap-2"
                >
                  <Database size={14} /> Ferramentas de Sistema
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {viewMode === "orders" ? (
          <>
            <AdminNav viewMode={viewMode} onViewModeChange={handleViewModeChange} />
            <OrdersTab />
          </>
        ) : (
          <Tabs value={inventoryTab} onValueChange={handleInventoryTabChange}>
            <AdminNav viewMode={viewMode} onViewModeChange={handleViewModeChange} />

            {/* === ABA CONFIGURAÇÕES === */}
            <TabsContent value="config" className="space-y-4">
              <ConfigTab settings={settings} setSettings={setSettings} />
            </TabsContent>

            {/* === ABA PRODUTOS === */}
            <TabsContent value="products">
              <ProductsTab
                allProducts={allProducts}
                categories={categories}
                tags={tags}
                onEditProduct={openProductModal}
                customKitEnabled={settings.features?.customKitEnabled ?? false}
              />
            </TabsContent>

            {/* === ABA NATURA === */}
            <TabsContent value="natura">
              <NaturaTab allProducts={allProducts} />
            </TabsContent>

            {/* === ABA VITRINE === */}
            <TabsContent value="sections" className="space-y-4">
              <SectionsTab
                settings={settings}
                setSettings={setSettings}
                allProducts={allProducts}
                uniqueCategories={uniqueCategories}
                categories={categories}
                tags={tags}
              />
            </TabsContent>

            <TabsContent value="balloons" className="space-y-4">
              <BalloonsTab
                balloonConfig={balloonConfig}
                setBalloonConfig={setBalloonConfig}
                allProducts={allProducts}
                allProductsStatus={allProductsStatus}
              />
            </TabsContent>

            {/* === ABA FITAS === */}
            <TabsContent value="ribbons">
              <RibbonsTab
                allProducts={allProducts}
                settings={settings}
                setSettings={setSettings}
                onEditProduct={openProductModal}
              />
            </TabsContent>
          </Tabs>
        )}

        {/* --- DISCREET SUPER ADMIN DIALOG --- */}
        <Dialog open={isSysToolsOpen} onOpenChange={setIsSysToolsOpen}>
          <DialogContent className="sm:max-w-3xl bg-slate-900 border-slate-800 text-slate-100 overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Settings2 className="text-red-500" /> Ferramentas de Sistema
                (Danger Zone)
              </DialogTitle>
              <DialogDescription className="sr-only">
                Ferramentas avançadas de manutenção. Ações aqui podem afetar os dados da loja inteira.
              </DialogDescription>
            </DialogHeader>
            <SuperAdminZone />
          </DialogContent>
        </Dialog>

        <SystemPasswordPrompt
          open={showSystemPasswordPrompt}
          onOpenChange={setShowSystemPasswordPrompt}
          onUnlocked={() => {
            unlockSystem();
            setIsSysToolsOpen(true);
          }}
        />

        {/* MODAL EDITAR PRODUTO (compartilhado entre Produtos e Fitas) */}
        <ProductFormDialog
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          productToEdit={editingProduct}
          onSuccess={() => setIsModalOpen(false)}
          categories={categories}
          tags={tags}
          customKitEnabled={settings.features?.customKitEnabled ?? false}
        />

        <ConfirmDialog
          open={confirmLogout}
          onOpenChange={setConfirmLogout}
          title="Sair do sistema?"
          description={
            draftsOnDevice > 0
              ? `Você tem ${draftsOnDevice} lançamento(s) começado(s) neste aparelho. Eles continuam guardados aqui e voltam quando você entrar de novo.`
              : "Você vai precisar entrar de novo com e-mail e senha."
          }
          confirmLabel="Sair"
          onConfirm={() => {
            setConfirmLogout(false);
            signOut(auth);
          }}
        />

        <ConfirmDialog
          open={!!pendingConfigDraft}
          onOpenChange={(open) => !open && handleDiscardConfigDraft()}
          title="Alterações não salvas encontradas"
          description="Você tem alterações não salvas nas Configurações/Balões. Deseja continuar de onde parou?"
          confirmLabel="Continuar rascunho"
          cancelLabel="Descartar"
          destructive={false}
          onConfirm={handleRestoreConfigDraft}
        />
      </div>
    </div>
  );
}
