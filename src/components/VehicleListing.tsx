import { useState } from 'react'
import { Check, Copy, ExternalLink, Loader2, MapPin, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react'
import type { ListingPlatform, ListingStatus, VehicleListing as Listing } from '../types'

const DEFAULT_PLATFORMS: ListingPlatform[] = [{ name: 'Leboncoin' }, { name: 'La Centrale' }]

const STATUS_CONFIG: Record<ListingStatus, { label: string; cls: string }> = {
  draft: { label: 'Brouillon', cls: 'bg-gray-100 text-gray-600' },
  published: { label: 'En ligne', cls: 'bg-green-100 text-green-700' },
  sold: { label: 'Vendu', cls: 'bg-blue-100 text-blue-700' },
}

function emptyListing(): Listing {
  return { title: '', description: '', status: 'draft', platforms: DEFAULT_PLATFORMS, updatedAt: new Date().toISOString() }
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="btn-secondary !px-3 !py-1.5 text-xs"
      disabled={!text}
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
      {copied ? 'Copié' : label}
    </button>
  )
}

interface Props {
  listing?: Listing
  onSave: (listing: Listing) => Promise<void>
}

export default function VehicleListing({ listing, onSave }: Props) {
  const [isEditing, setIsEditing] = useState(!listing)
  const [form, setForm] = useState<Listing>(listing ?? emptyListing())
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = <K extends keyof Listing>(key: K, value: Listing[K]) => setForm(f => ({ ...f, [key]: value }))
  const setPlatform = (i: number, patch: Partial<ListingPlatform>) =>
    set('platforms', form.platforms.map((p, j) => (j === i ? { ...p, ...patch } : p)))

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSaving(true)
    setError(null)
    try {
      const clean: Listing = {
        ...form,
        title: form.title.trim(),
        location: form.location?.trim() || undefined,
        platforms: form.platforms
          .map(p => ({ name: p.name.trim(), url: p.url?.trim() || undefined }))
          .filter(p => p.name),
        updatedAt: new Date().toISOString(),
      }
      await onSave(clean)
      setForm(clean)
      setIsEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'enregistrement")
    } finally {
      setIsSaving(false)
    }
  }

  if (isEditing) {
    return (
      <form onSubmit={save} className="card p-5 space-y-4">
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          L'annonce est visible par toute personne qui a le lien de partage du véhicule : n'y mettez pas d'informations privées (prix plancher, coordonnées…).
        </p>

        <div>
          <label className="form-label">Titre</label>
          <input className="form-input" value={form.title} onChange={e => set('title', e.target.value)} placeholder="Ex. Citroën DS3 1.6 HDi 110 Sport Chic – 2011 – 101 000 km" required />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="form-label">Prix affiché (€)</label>
            <input
              className="form-input"
              type="number"
              min={0}
              value={form.price ?? ''}
              onChange={e => set('price', e.target.value === '' ? undefined : Number(e.target.value))}
            />
          </div>
          <div>
            <label className="form-label">Lieu</label>
            <input className="form-input" value={form.location ?? ''} onChange={e => set('location', e.target.value)} placeholder="Ville (code postal)" />
          </div>
          <div>
            <label className="form-label">Statut</label>
            <select className="form-select" value={form.status} onChange={e => set('status', e.target.value as ListingStatus)}>
              {Object.entries(STATUS_CONFIG).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
        </div>

        <div>
          <label className="form-label">Description</label>
          <textarea className="form-textarea font-mono text-xs" rows={18} value={form.description} onChange={e => set('description', e.target.value)} />
        </div>

        <div>
          <label className="form-label">Sites de diffusion</label>
          <div className="space-y-2">
            {form.platforms.map((p, i) => (
              <div key={i} className="flex gap-2">
                <input className="form-input !w-40 shrink-0" value={p.name} onChange={e => setPlatform(i, { name: e.target.value })} placeholder="Site" />
                <input className="form-input" type="url" value={p.url ?? ''} onChange={e => setPlatform(i, { url: e.target.value })} placeholder="Lien de l'annonce (une fois publiée)" />
                <button
                  type="button"
                  className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                  onClick={() => set('platforms', form.platforms.filter((_, j) => j !== i))}
                  aria-label="Retirer ce site"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            <button type="button" className="text-sm text-blue-600 hover:text-blue-700 inline-flex items-center gap-1" onClick={() => set('platforms', [...form.platforms, { name: '' }])}>
              <Plus className="w-4 h-4" /> Ajouter un site
            </button>
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex gap-3 pt-2">
          {listing && (
            <button type="button" className="btn-secondary flex-1" disabled={isSaving} onClick={() => { setForm(listing); setIsEditing(false) }}>
              Annuler
            </button>
          )}
          <button type="submit" className="btn-primary flex-1 justify-center" disabled={isSaving}>
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            Enregistrer l'annonce
          </button>
        </div>
      </form>
    )
  }

  const status = STATUS_CONFIG[form.status]
  const fullText = [form.title, form.price != null ? `${form.price.toLocaleString('fr-FR')} €` : '', form.description].filter(Boolean).join('\n\n')

  return (
    <div className="card p-5 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <Megaphone className="w-4 h-4 text-blue-600 shrink-0" />
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${status.cls}`}>{status.label}</span>
          </div>
          <h3 className="font-semibold text-gray-900">{form.title}</h3>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-sm text-gray-500">
            {form.price != null && <span className="text-lg font-bold text-gray-900">{form.price.toLocaleString('fr-FR')} €</span>}
            {form.location && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{form.location}</span>}
          </div>
        </div>
        <button className="btn-secondary shrink-0" onClick={() => setIsEditing(true)}>
          <Pencil className="w-4 h-4" />
          <span className="hidden sm:inline">Modifier</span>
        </button>
      </div>

      {form.platforms.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {form.platforms.map((p, i) =>
            p.url ? (
              <a key={i} href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-green-200 bg-green-50 text-green-700 text-sm hover:bg-green-100">
                {p.name} <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <span key={i} className="inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-500 text-sm">
                {p.name} · pas encore publié
              </span>
            )
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <CopyButton text={form.title} label="Copier le titre" />
        <CopyButton text={form.description} label="Copier la description" />
        <CopyButton text={fullText} label="Tout copier" />
      </div>

      <pre className="whitespace-pre-wrap font-sans text-sm text-gray-700 bg-gray-50 rounded-lg p-4 border border-gray-100">{form.description}</pre>

      <p className="text-xs text-gray-400">Mis à jour le {new Date(form.updatedAt).toLocaleDateString('fr-FR')}</p>
    </div>
  )
}
