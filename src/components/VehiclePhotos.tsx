import { useEffect, useRef, useState } from 'react'
import { Camera, Check, CheckSquare, ChevronLeft, ChevronRight, ImagePlus, Loader2, Trash2, X } from 'lucide-react'
import type { Attachment } from '../types'
import { supabase } from '../lib/supabase'
import ConfirmDialog from './ConfirmDialog'

const BUCKET = 'intervention-attachments'
const MAX_DIMENSION = 2000
const JPEG_QUALITY = 0.85

/** Resize large photos client-side so uploads stay light. Falls back to the original file if the browser can't decode it (e.g. HEIC outside Safari). */
async function compressImage(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
    const width = Math.round(bitmap.width * scale)
    const height = Math.round(bitmap.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
    if (!blob || blob.size >= file.size) return file
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg'
    return new File([blob], name, { type: 'image/jpeg' })
  } catch {
    return file
  }
}

interface Props {
  photos: Attachment[]
  /** Required to upload: photos are stored under `${userId}/vehicle-photos/${vehicleId}/`. */
  vehicleId?: string
  /** When provided, the gallery is editable (add / delete). */
  onChange?: (photos: Attachment[]) => Promise<void>
}

export default function VehiclePhotos({ photos, vehicleId, onChange }: Props) {
  const editable = !!onChange && !!vehicleId
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [lightbox, setLightbox] = useState<number | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Paths awaiting delete confirmation. */
  const [toDelete, setToDelete] = useState<string[] | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!photos.length) return
    let cancelled = false
    supabase.storage
      .from(BUCKET)
      .createSignedUrls(photos.map(p => p.path), 3600)
      .then(({ data }) => {
        if (cancelled || !data) return
        const result: Record<string, string> = {}
        for (const item of data) {
          if (item.path && item.signedUrl) result[item.path] = item.signedUrl
        }
        setUrls(result)
      })
    return () => { cancelled = true }
  }, [photos])

  // Keyboard navigation in the lightbox
  useEffect(() => {
    if (lightbox === null || toDelete) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null)
      if (e.key === 'ArrowRight') setLightbox(i => (i === null ? i : (i + 1) % photos.length))
      if (e.key === 'ArrowLeft') setLightbox(i => (i === null ? i : (i - 1 + photos.length) % photos.length))
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [lightbox, photos.length, toDelete])

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length || !onChange || !vehicleId) return
    setIsUploading(true)
    setError(null)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Session expirée, reconnectez-vous.')
      const uploaded: Attachment[] = []
      let failed = 0
      for (const original of Array.from(files)) {
        if (!original.type.startsWith('image/') && !/\.(heic|heif)$/i.test(original.name)) { failed++; continue }
        const file = await compressImage(original)
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
        const path = `${user.id}/vehicle-photos/${vehicleId}/${Date.now()}_${safeName}`
        const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined })
        if (upErr) { failed++; continue }
        uploaded.push({ name: file.name, path, mimeType: file.type, size: file.size, uploadedAt: new Date().toISOString() })
      }
      if (uploaded.length) await onChange([...photos, ...uploaded])
      if (failed) setError(`${failed} photo${failed > 1 ? 's' : ''} n'${failed > 1 ? 'ont' : 'a'} pas pu être envoyée${failed > 1 ? 's' : ''}.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur lors de l'envoi des photos")
    } finally {
      setIsUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const toggleSelected = (path: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const exitSelection = () => {
    setSelecting(false)
    setSelected(new Set())
  }

  const confirmDelete = async () => {
    if (!toDelete?.length || !onChange) return
    const targets = new Set(toDelete)
    const remaining = photos.filter(p => !targets.has(p.path))
    setToDelete(null)
    setError(null)
    setIsDeleting(true)
    try {
      // Update the vehicle first: an orphan file in storage is harmless, a dangling reference is not.
      await onChange(remaining)
      await supabase.storage.from(BUCKET).remove([...targets])
      exitSelection()
      setLightbox(i => (i === null || !remaining.length ? null : Math.min(i, remaining.length - 1)))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur lors de la suppression')
    } finally {
      setIsDeleting(false)
    }
  }

  if (!editable && !photos.length) return null

  const current = lightbox !== null ? photos[lightbox] : null

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-4 mb-4">
        <h2 className="font-semibold text-gray-900 flex items-center gap-2">
          <Camera className="w-4 h-4 text-blue-600" />
          Photos
          {photos.length > 0 && <span className="text-xs font-normal text-gray-400">({photos.length})</span>}
        </h2>
        {editable && (
          <div className="flex items-center gap-2">
            {photos.length > 0 && (selecting ? (
              <>
                <button className="btn-secondary" onClick={exitSelection}>Annuler</button>
                <button
                  className="btn-danger"
                  disabled={!selected.size || isDeleting}
                  onClick={() => setToDelete([...selected])}
                >
                  {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  Supprimer{selected.size > 0 && ` (${selected.size})`}
                </button>
              </>
            ) : (
              <button className="btn-secondary" onClick={() => setSelecting(true)}>
                <CheckSquare className="w-4 h-4" />
                Sélectionner
              </button>
            ))}
            <input
              ref={inputRef}
              type="file"
              accept="image/*,.heic,.heif"
              multiple
              className="hidden"
              onChange={e => handleFiles(e.target.files)}
            />
            {!selecting && (
              <button className="btn-secondary" disabled={isUploading} onClick={() => inputRef.current?.click()}>
                {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                <span className="sm:hidden">{isUploading ? 'Envoi…' : 'Ajouter'}</span>
                <span className="hidden sm:inline">{isUploading ? 'Envoi en cours…' : 'Ajouter des photos'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      {selecting && (
        <div className="flex items-center justify-between text-sm text-gray-500 mb-3">
          <span>{selected.size ? `${selected.size} photo${selected.size > 1 ? 's' : ''} sélectionnée${selected.size > 1 ? 's' : ''}` : 'Touchez les photos à supprimer'}</span>
          <button
            className="text-blue-600 hover:underline"
            onClick={() => setSelected(selected.size === photos.length ? new Set() : new Set(photos.map(p => p.path)))}
          >
            {selected.size === photos.length ? 'Tout désélectionner' : 'Tout sélectionner'}
          </button>
        </div>
      )}

      {photos.length === 0 ? (
        <button
          onClick={() => inputRef.current?.click()}
          disabled={isUploading}
          className="w-full border-2 border-dashed border-gray-200 rounded-xl py-8 text-sm text-gray-400 hover:border-blue-300 hover:text-blue-600 transition-colors"
        >
          Ajoutez des photos du véhicule (extérieur, intérieur, compteur, défauts…)
        </button>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
          {photos.map((p, i) => {
            const isSelected = selected.has(p.path)
            return (
              <div
                key={p.path}
                className={`relative group aspect-square rounded-lg overflow-hidden bg-gray-100 ${isSelected ? 'ring-2 ring-red-500 ring-offset-1' : ''}`}
              >
                {urls[p.path] ? (
                  <img
                    src={urls[p.path]}
                    alt={p.name}
                    loading="lazy"
                    className={`w-full h-full object-cover transition-opacity ${selecting ? 'cursor-pointer' : 'cursor-zoom-in'} ${isSelected ? 'opacity-70' : ''}`}
                    onClick={() => (selecting ? toggleSelected(p.path) : setLightbox(i))}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-gray-300" />
                  </div>
                )}
                {editable && selecting && (
                  <button
                    onClick={() => toggleSelected(p.path)}
                    className={`absolute top-1 right-1 w-6 h-6 rounded-full border-2 flex items-center justify-center ${isSelected ? 'bg-red-500 border-red-500 text-white' : 'bg-black/30 border-white'}`}
                    aria-label={isSelected ? 'Désélectionner la photo' : 'Sélectionner la photo'}
                    aria-pressed={isSelected}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                  </button>
                )}
                {editable && !selecting && (
                  <button
                    onClick={() => setToDelete([p.path])}
                    // Always visible on touch screens (no hover); revealed on hover with a mouse.
                    className="absolute top-1 right-1 p-1.5 rounded-md bg-black/50 text-white transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:!opacity-100"
                    aria-label="Supprimer la photo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {current && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center" onClick={() => setLightbox(null)}>
          <div className="absolute top-4 right-4 flex items-center gap-2">
            {editable && (
              <button
                className="p-2 text-white/80 hover:text-red-400"
                onClick={e => { e.stopPropagation(); setToDelete([current.path]) }}
                aria-label="Supprimer cette photo"
              >
                <Trash2 className="w-6 h-6" />
              </button>
            )}
            <button className="p-2 text-white/80 hover:text-white" aria-label="Fermer">
              <X className="w-6 h-6" />
            </button>
          </div>
          {photos.length > 1 && (
            <>
              <button
                className="absolute left-2 sm:left-4 p-2 text-white/80 hover:text-white"
                onClick={e => { e.stopPropagation(); setLightbox((lightbox! - 1 + photos.length) % photos.length) }}
                aria-label="Photo précédente"
              >
                <ChevronLeft className="w-8 h-8" />
              </button>
              <button
                className="absolute right-2 sm:right-4 p-2 text-white/80 hover:text-white"
                onClick={e => { e.stopPropagation(); setLightbox((lightbox! + 1) % photos.length) }}
                aria-label="Photo suivante"
              >
                <ChevronRight className="w-8 h-8" />
              </button>
            </>
          )}
          <img
            src={urls[current.path]}
            alt={current.name}
            className="max-w-[90vw] max-h-[85vh] object-contain"
            onClick={e => e.stopPropagation()}
          />
          <p className="absolute bottom-4 text-white/60 text-sm">{lightbox! + 1} / {photos.length}</p>
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title={toDelete.length > 1 ? `Supprimer ${toDelete.length} photos` : 'Supprimer la photo'}
          message={toDelete.length > 1 ? 'Ces photos seront définitivement supprimées.' : 'Cette photo sera définitivement supprimée.'}
          onConfirm={confirmDelete}
          onCancel={() => setToDelete(null)}
        />
      )}
    </div>
  )
}
