import {
  ArrowLeft,
  ArrowRight,
  Box,
  ExternalLink,
  ImagePlus,
  Loader2,
  Plus,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { categories, STOCK_COLORS } from "../../data/catalog";
import { deleteProduct, fetchAllProducts, saveProduct, uploadProductFile } from "../../lib/api";
import { loadChannelFees, loadCostSettings, loadProductCosts, loadStock, saveProductCost, type StockData } from "../../lib/costs/api";
import type { ChannelFee, CostSettings } from "../../lib/costs/pricing";
import { EMPTY_SHEET, type CostSheet } from "../../lib/costs/stock";
import CostSheetCard from "./CostSheetCard";
import { LIMITS } from "../../lib/limits";
import { resizeImage } from "../../lib/files";
import { formatBRL } from "../../lib/format";
import { invalidateProducts } from "../../lib/useProducts";
import type { CategorySlug, PriceTier, Product } from "../../types";
import { FileImage, useFileUrl } from "./FileImage";

const Model3D = lazy(() => import("../../components/Model3D"));

const QUALITY = [
  { label: "Leve", tris: 50_000, hint: "carrega mais rápido no celular" },
  { label: "Normal", tris: 100_000, hint: "recomendado" },
  { label: "Detalhado", tris: 200_000, hint: "arquivo maior" },
];

export function slugify(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " e ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function blankProduct(sort: number): Product {
  return {
    id: `p-${Date.now().toString(36)}`,
    slug: "",
    name: "",
    category: "decoracao",
    price: 0,
    maxInstallments: 1,
    shortDescription: "",
    description: "",
    productionDays: 5,
    customization: { colors: [...STOCK_COLORS] },
    featured: false,
    active: true,
    sort,
  };
}

interface ModelInfo {
  status: "idle" | "working" | "done" | "error";
  message?: string;
  file?: File;
  previewUrl?: string;
  triangles?: number;
  originalTriangles?: number;
  bytes?: number;
  colors?: string[];
  size?: [number, number, number];
}

export default function ProductEditor() {
  const { id } = useParams();
  const isNew = id === "novo";
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Product | null>(null);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [model, setModel] = useState<ModelInfo>({ status: "idle" });
  const [quality, setQuality] = useState(1);
  const photoInput = useRef<HTMLInputElement>(null);
  // Ficha de custo e cores do estoque (013). Sem a migration: a ficha some e as cores voltam às padrão.
  const [costCtx, setCostCtx] = useState<{ settings: CostSettings; fees: ChannelFee[]; stock: StockData } | null>(null);
  const [costError, setCostError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<CostSheet | null>(null);
  const [sheetDirty, setSheetDirty] = useState(false);
  const modelInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchAllProducts()
      .then((all) => {
        if (isNew) {
          setDraft(blankProduct(Math.max(0, ...all.map((p) => p.sort ?? 0)) + 10));
          return;
        }
        const p = all.find((x) => x.id === id);
        if (!p) setError("Produto não encontrado.");
        else setDraft(structuredClone(p));
      })
      .catch((e) => setError(e.message));
  }, [id, isNew]);

  useEffect(() => {
    Promise.all([loadCostSettings(), loadChannelFees(), loadStock(), loadProductCosts()])
      .then(([settings, fees, stock, sheets]) => {
        setCostCtx({ settings, fees, stock });
        setSheet(structuredClone((!isNew && id && sheets[id]) || EMPTY_SHEET));
      })
      .catch((e) => {
        setCostError(e instanceof Error ? e.message : "Erro ao carregar a ficha de custo");
        setSheet(structuredClone(EMPTY_SHEET));
      });
  }, [id, isNew]);

  // Libera a URL temporária da prévia do modelo
  useEffect(() => () => {
    if (model.previewUrl) URL.revokeObjectURL(model.previewUrl);
  }, [model.previewUrl]);

  const savedModelUrl = useFileUrl(model.previewUrl ? undefined : draft?.model);

  if (!draft) {
    return error ? <p className="mt-6 rounded-xl bg-brand-soft p-3 font-bold text-brand">{error}</p> : <p className="mt-6 text-ink/50">Carregando…</p>;
  }

  const set = (patch: Partial<Product>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setCustom = (patch: Partial<Product["customization"]>) =>
    setDraft((d) => (d ? { ...d, customization: { ...d.customization, ...patch } } : d));

  const photos = [draft.image, ...(draft.gallery ?? [])].filter((x): x is string => !!x);
  const setPhotos = (list: string[]) => set({ image: list[0], gallery: list.slice(1) });

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading((n) => n + files.length);
    const added: string[] = [];
    for (const f of Array.from(files)) {
      try {
        const blob = await resizeImage(f);
        added.push(await uploadProductFile(blob, "fotos", "jpg"));
      } catch (e) {
        setError(`Não foi possível enviar ${f.name}: ${e instanceof Error ? e.message : "erro"}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    setDraft((d) => {
      if (!d) return d;
      const list = [d.image, ...(d.gallery ?? [])].filter((x): x is string => !!x).concat(added);
      return { ...d, image: list[0], gallery: list.slice(1) };
    });
  }

  async function processModel(file: File, q = quality) {
    setError(null);
    setModel({ status: "working", message: "Preparando…", file });
    try {
      const { convertModel } = await import("../../lib/modelConvert");
      const r = await convertModel(file, QUALITY[q].tris, (message) => setModel((m) => ({ ...m, message })));
      setModel((m) => ({ ...m, message: "Enviando…" }));
      const ref = await uploadProductFile(r.blob, "modelos", "glb");
      set({ model: ref });
      setModel({
        status: "done",
        file,
        previewUrl: URL.createObjectURL(r.blob),
        triangles: r.triangles,
        originalTriangles: r.originalTriangles,
        bytes: r.blob.size,
        colors: r.colors,
        size: r.size,
      });
    } catch (e) {
      setModel({ status: "error", message: e instanceof Error ? e.message : "Erro ao processar o modelo.", file });
    }
  }

  function validate(p: Product): string | null {
    if (!p.name.trim()) return "Dê um nome ao produto.";
    if (!p.slug) return "Preencha o endereço (slug).";
    if (!(p.price > 0)) return "Informe o preço.";
    const tiers = p.tiers ?? [];
    if (tiers.some((t) => !(t.min > 1) || !(t.price > 0))) return "Faixas de atacado: quantidade mínima acima de 1 e preço maior que zero.";
    if (new Set(tiers.map((t) => t.min)).size !== tiers.length) return "Faixas de atacado com a mesma quantidade mínima.";
    if (p.customization.text && !p.customization.text.label.trim()) return "Dê um nome ao campo de texto da personalização.";
    return null;
  }

  async function save() {
    if (!draft) return;
    const p: Product = {
      ...draft,
      name: draft.name.trim(),
      slug: slugify(draft.slug),
      tiers: draft.tiers?.length ? [...draft.tiers].sort((a, b) => a.min - b.min) : undefined,
      customization: {
        ...draft.customization,
        colors: draft.customization.colors?.length ? draft.customization.colors : undefined,
      },
    };
    const problem = validate(p);
    if (problem) {
      setError(problem);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveProduct(p);
      if (sheetDirty && sheet) await saveProductCost(p.id, sheet);
      invalidateProducts();
      navigate("/painel/produtos");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!draft || !confirm(`Excluir "${draft.name}"? Pedidos antigos continuam com o nome e o preço salvos. Para só tirar da loja, desmarque "Mostrar na loja".`)) return;
    try {
      await deleteProduct(draft.id);
      invalidateProducts();
      navigate("/painel/produtos");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao excluir.");
    }
  }

  const tiers = draft.tiers ?? [];
  // Cores: as dos carretéis ativos (Estoque). Sem carretel cadastrado, as padrão. Cor marcada que não está no estoque continua na lista.
  const spoolColors = [...new Set((costCtx?.stock.spools ?? []).filter((s) => s.ativo).map((s) => s.cor.trim()))].sort((a, b) => a.localeCompare(b));
  const colorBase = spoolColors.length ? spoolColors : STOCK_COLORS;
  const colorOptions = [...colorBase, ...(draft.customization.colors ?? []).filter((c) => !colorBase.includes(c))];
  const inStock = (c: string) =>
    !spoolColors.length || (costCtx?.stock.spools ?? []).some((s) => s.ativo && s.cor.trim().toLowerCase() === c.toLowerCase() && s.pesoRestanteG > (costCtx?.settings.alertaCarretelG ?? 0));
  const setTier = (i: number, patch: Partial<PriceTier>) => set({ tiers: tiers.map((t, k) => (k === i ? { ...t, ...patch } : t)) });
  const text = draft.customization.text;
  const modelUrl = model.previewUrl ?? savedModelUrl;
  const previewColor = draft.customization.colors?.[0];

  return (
    <section className="pb-28 pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/painel/produtos" className="text-ink/50 hover:text-brand" aria-label="Voltar"><ArrowLeft /></Link>
        <h1 className="mr-auto text-3xl font-black">{isNew ? "Novo produto" : draft.name || "Produto"}</h1>
        {!isNew && draft.active && (
          <a href={`/produto/${draft.slug}`} target="_blank" rel="noreferrer" className="btn-outline py-2"><ExternalLink size={16} /> Ver na loja</a>
        )}
      </div>

      {error && <p className="mt-4 rounded-xl bg-brand-soft p-3 font-bold text-brand">{error}</p>}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Card title="Informações">
            <Field label="Nome do produto">
              <input
                className="input"
                value={draft.name}
                onChange={(e) => set({ name: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })}
                placeholder="Ex.: Chaveiro com nome"
              />
            </Field>
            <Field label="Endereço na loja" hint={`alinaka…/produto/${draft.slug || "…"}`}>
              <input
                className="input"
                value={draft.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  set({ slug: e.target.value.toLowerCase().replace(/\s+/g, "-") });
                }}
                onBlur={() => set({ slug: slugify(draft.slug) })}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Categoria">
                <select className="input" value={draft.category} onChange={(e) => set({ category: e.target.value as CategorySlug })}>
                  {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Medidas (opcional)">
                <input className="input" value={draft.size ?? ""} onChange={(e) => set({ size: e.target.value || undefined })} placeholder="Ex.: ≈ 6 cm" />
              </Field>
            </div>
            <Field label="Resumo (aparece abaixo do nome)">
              <input className="input" value={draft.shortDescription} maxLength={140} onChange={(e) => set({ shortDescription: e.target.value })} />
            </Field>
            <Field label="Descrição">
              <textarea className="input min-h-32" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
          </Card>

          <Card title="Preço e prazo">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Preço (R$)">
                <input className="input" type="number" min={0} step="0.01" value={draft.price || ""} onChange={(e) => set({ price: Number(e.target.value) })} />
              </Field>
              <Field label="Parcelas sem juros">
                <select className="input" value={draft.maxInstallments} onChange={(e) => set({ maxInstallments: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n === 1 ? "Só à vista" : `Até ${n}x`}</option>)}
                </select>
              </Field>
              <Field label="Prazo (dias úteis)">
                <input className="input" type="number" min={1} value={draft.productionDays || ""} onChange={(e) => set({ productionDays: Math.max(1, Number(e.target.value)) })} />
              </Field>
            </div>
            <div>
              <p className="label">Preço por quantidade (atacado)</p>
              {tiers.length === 0 && <p className="mb-2 text-sm text-ink/50">Sem faixas: o preço é o mesmo para qualquer quantidade.</p>}
              <div className="space-y-2">
                {tiers.map((t, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <span className="text-ink/60">A partir de</span>
                    <input className="input w-24 py-2" type="number" min={2} value={t.min || ""} onChange={(e) => setTier(i, { min: Number(e.target.value) })} />
                    <span className="text-ink/60">un.,</span>
                    <input className="input w-28 py-2" type="number" min={0} step="0.01" value={t.price || ""} onChange={(e) => setTier(i, { price: Number(e.target.value) })} />
                    <span className="text-ink/60">cada</span>
                    <button type="button" className="ml-auto p-2 text-ink/40 hover:text-brand" onClick={() => set({ tiers: tiers.filter((_, k) => k !== i) })} aria-label="Remover faixa"><X size={16} /></button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="btn-soft mt-2 py-2 text-sm"
                onClick={() => {
                  const last = tiers[tiers.length - 1];
                  set({ tiers: [...tiers, { min: last ? last.min * 2 : 50, price: last ? last.price : draft.price }] });
                }}
              >
                <Plus size={16} /> Adicionar faixa
              </button>
            </div>
          </Card>

          {sheet && (
            <CostSheetCard
              key={`${id}-${costCtx ? "ok" : "sem"}`}
              sheet={sheet}
              onChange={(s) => { setSheet(s); setSheetDirty(true); }}
              priceReais={draft.price}
              tiers={tiers}
              colors={colorOptions}
              ctx={costCtx}
              error={costError}
            />
          )}

          <Card title="Personalização">
            <Check checked={!!text} onChange={(on) => setCustom({ text: on ? { label: "Nome", placeholder: "", maxLength: 20, required: true } : undefined })}>
              Cliente escreve um texto (nome, frase…)
            </Check>
            {text && (
              <div className="grid gap-4 rounded-lg bg-cream p-3 sm:grid-cols-2">
                <Field label="Nome do campo">
                  <input className="input" value={text.label} onChange={(e) => setCustom({ text: { ...text, label: e.target.value } })} placeholder="Ex.: Nome na porta" />
                </Field>
                <Field label="Exemplo (placeholder)">
                  <input className="input" value={text.placeholder ?? ""} onChange={(e) => setCustom({ text: { ...text, placeholder: e.target.value } })} placeholder="Ex.: João & Maria" />
                </Field>
                <Field label="Máximo de letras">
                  <input className="input" type="number" min={1} max={LIMITS.text} value={text.maxLength} onChange={(e) => setCustom({ text: { ...text, maxLength: Math.min(LIMITS.text, Math.max(1, Number(e.target.value))) } })} />
                </Field>
                <div className="flex items-end pb-3">
                  <Check checked={text.required} onChange={(on) => setCustom({ text: { ...text, required: on } })}>Obrigatório</Check>
                </div>
              </div>
            )}
            <div>
              <p className="label">Cores que o cliente pode escolher</p>
              <p className="-mt-1 mb-2 text-xs text-ink/45">{spoolColors.length ? "Vêm dos carretéis ativos do Estoque. A loja só mostra cor com carretel acima do alerta." : "Cadastre os carretéis em Estoque para a lista seguir o que existe na prateleira."}</p>
              <div className="flex flex-wrap gap-4">
                {colorOptions.map((c) => {
                  const list = draft.customization.colors ?? [];
                  return (
                    <Check key={c} checked={list.includes(c)} onChange={(on) => setCustom({ colors: on ? colorOptions.filter((x) => x === c || list.includes(x)) : list.filter((x) => x !== c) })}>
                      {c}{!inStock(c) && <span className="font-normal text-brand"> (sem estoque: não aparece na loja)</span>}
                    </Check>
                  );
                })}
              </div>
            </div>
            <Check checked={!!draft.customization.photoReference} onChange={(on) => setCustom({ photoReference: on || undefined })}>
              Pedir fotos de referência pelo WhatsApp depois do pedido
            </Check>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Fotos">
            <p className="-mt-2 text-sm text-ink/55">A primeira é a capa (aparece na vitrine). As fotos são reduzidas automaticamente.</p>
            <div className="grid grid-cols-3 gap-2">
              {photos.map((src, i) => (
                <div key={src} className="group relative aspect-square overflow-hidden rounded-lg bg-cream ring-1 ring-ink/10">
                  <FileImage src={src} alt={`Foto ${i + 1}`} />
                  {i === 0 && <span className="absolute left-1 top-1 rounded bg-brand px-1.5 py-0.5 text-[10px] font-black text-white">CAPA</span>}
                  <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 p-1 text-white opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
                    <button type="button" disabled={i === 0} onClick={() => setPhotos(move(photos, i, i - 1))} className="p-1 disabled:opacity-30" aria-label="Mover para a esquerda"><ArrowLeft size={14} /></button>
                    {i !== 0 && <button type="button" onClick={() => setPhotos(move(photos, i, 0))} className="p-1" aria-label="Usar como capa" title="Usar como capa"><Star size={14} /></button>}
                    <button type="button" onClick={() => setPhotos(photos.filter((_, k) => k !== i))} className="p-1" aria-label="Remover foto"><Trash2 size={14} /></button>
                    <button type="button" disabled={i === photos.length - 1} onClick={() => setPhotos(move(photos, i, i + 1))} className="p-1 disabled:opacity-30" aria-label="Mover para a direita"><ArrowRight size={14} /></button>
                  </div>
                </div>
              ))}
              {Array.from({ length: uploading }).map((_, i) => (
                <div key={`up-${i}`} className="flex aspect-square items-center justify-center rounded-lg bg-cream"><Loader2 className="animate-spin text-ink/40" /></div>
              ))}
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-ink/20 text-xs font-bold text-ink/50 hover:border-brand hover:text-brand"
              >
                <ImagePlus size={22} /> Adicionar
              </button>
            </div>
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                addPhotos(e.target.files);
                e.target.value = "";
              }}
            />
          </Card>

          <Card title="Modelo 3D">
            <p className="-mt-2 text-sm text-ink/55">
              Envie o <b>.3mf</b> do Bambu Studio, um <b>.stl</b> ou <b>.glb</b>. O painel simplifica o modelo para abrir rápido no celular e mantém a cor de cada peça.
            </p>
            <div className="flex flex-wrap gap-1 rounded-lg bg-cream p-1 text-sm font-bold">
              {QUALITY.map((q, i) => (
                <button
                  key={q.label}
                  type="button"
                  title={q.hint}
                  onClick={() => {
                    setQuality(i);
                    if (model.file && model.status !== "working") processModel(model.file, i);
                  }}
                  className={`flex-1 rounded-md px-2 py-1.5 ${quality === i ? "bg-surface text-ink shadow-sm" : "text-ink/50"}`}
                >
                  {q.label}
                </button>
              ))}
            </div>

            {modelUrl && model.status !== "working" && (
              <div className="aspect-square overflow-hidden rounded-lg bg-cream">
                <Suspense fallback={null}>
                  <Model3D url={modelUrl} color={previewColor} doorText={text ? text.placeholder?.replace(/^Ex\.:\s*/, "") : undefined} />
                </Suspense>
              </div>
            )}
            {model.status === "working" && (
              <div className="flex aspect-square flex-col items-center justify-center gap-2 rounded-lg bg-cream text-sm font-bold text-ink/60">
                <Loader2 className="animate-spin" /> {model.message}
              </div>
            )}
            {model.status === "error" && <p className="rounded-lg bg-brand-soft p-3 text-sm font-bold text-brand">{model.message}</p>}
            {model.status === "done" && (
              <div className="space-y-1 text-sm text-ink/70">
                <p>
                  <b>{model.file?.name}</b>
                </p>
                <p>
                  {model.originalTriangles! > model.triangles!
                    ? `${fmtN(model.originalTriangles!)} → ${fmtN(model.triangles!)} triângulos`
                    : `${fmtN(model.triangles!)} triângulos`}{" "}
                  · {(model.bytes! / 1024 / 1024).toFixed(1)} MB
                </p>
                {model.size && <p>Medidas: {model.size.map((n) => Math.round(n)).join(" × ")} mm</p>}
                {model.colors && model.colors.length > 1 && (
                  <p className="flex items-center gap-1.5">
                    Cores das peças:
                    {model.colors.map((c) => <span key={c} className="h-4 w-4 rounded-full ring-1 ring-ink/20" style={{ background: c }} />)}
                  </p>
                )}
                {model.colors?.length === 1 && <p>Uma cor só: na loja, o modelo fica com a cor que o cliente escolher.</p>}
              </div>
            )}

            <div className="flex gap-2">
              <button type="button" className="btn-soft flex-1 py-2 text-sm" disabled={model.status === "working"} onClick={() => modelInput.current?.click()}>
                <Upload size={16} /> {draft.model ? "Trocar modelo" : "Enviar modelo"}
              </button>
              {draft.model && (
                <button
                  type="button"
                  className="btn-outline px-3 py-2"
                  aria-label="Remover modelo"
                  onClick={() => {
                    set({ model: undefined });
                    setModel({ status: "idle" });
                  }}
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            <input
              ref={modelInput}
              type="file"
              accept=".3mf,.stl,.glb"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) processModel(f);
                e.target.value = "";
              }}
            />
            <p className="flex gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
              <Box size={16} className="shrink-0" />
              <span>
                Só publique modelos criados por vocês ou com licença que permita uso comercial. O arquivo 3D fica acessível para quem visita a
                loja, e modelos do MakerWorld/Printables com licença padrão normalmente não permitem isso.
              </span>
            </p>
          </Card>

          <Card title="Vitrine">
            <Check checked={draft.active} onChange={(on) => set({ active: on })}>Mostrar na loja</Check>
            <Check checked={!!draft.featured} onChange={(on) => set({ featured: on })}>Selo “Destaque” e vitrine na página inicial (use em no máximo 3 produtos)</Check>
            <Field label="Ordem na vitrine (menor aparece primeiro)">
              <input className="input" type="number" value={draft.sort ?? 100} onChange={(e) => set({ sort: Number(e.target.value) })} />
            </Field>
          </Card>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
          {!isNew && (
            <button type="button" onClick={remove} className="btn-outline py-2 text-brand"><Trash2 size={16} /> Excluir</button>
          )}
          <p className="ml-auto hidden text-sm text-ink/50 sm:block">
            {draft.name || "Sem nome"} · {formatBRL(draft.price || 0)}
          </p>
          <Link to="/painel/produtos" className="btn-outline py-2">Cancelar</Link>
          <button type="button" onClick={save} disabled={saving || uploading > 0 || model.status === "working"} className="btn-primary py-2">
            {saving ? <Loader2 size={16} className="animate-spin" /> : null} Salvar
          </button>
        </div>
      </div>
    </section>
  );
}

const fmtN = (n: number) => Math.round(n).toLocaleString("pt-BR");

function move<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="card space-y-4 p-5">
      <h2 className="text-lg font-black">{title}</h2>
      {children}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink/45">{hint}</span>}
    </label>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
      <input type="checkbox" className="h-4 w-4 accent-brand" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}
