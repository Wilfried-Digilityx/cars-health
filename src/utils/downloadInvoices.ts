import JSZip from 'jszip'
import { supabase } from '../lib/supabase'
import type { Intervention } from '../types'

function sanitize(name: string) {
  return name.replace(/[/\\?%*:|"<>]/g, '-').trim()
}

export async function downloadInterventionAttachmentsZip(
  vehicleLabel: string,
  interventions: Intervention[]
) {
  const withAttachments = interventions
    .filter(i => i.attachments && i.attachments.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date))

  if (withAttachments.length === 0) return false

  const zip = new JSZip()

  for (const intervention of withAttachments) {
    const year = intervention.date.slice(0, 4)
    const yearFolder = zip.folder(year)!
    const datePrefix = intervention.date

    for (const attachment of intervention.attachments ?? []) {
      const { data, error } = await supabase.storage
        .from('intervention-attachments')
        .createSignedUrl(attachment.path, 3600)
      if (error || !data?.signedUrl) continue

      const response = await fetch(data.signedUrl)
      if (!response.ok) continue
      const blob = await response.blob()

      const fileName = sanitize(`${datePrefix}_${intervention.title}_${attachment.name}`)
      yearFolder.file(fileName, blob)
    }
  }

  const content = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(content)
  const a = document.createElement('a')
  a.href = url
  a.download = `${sanitize(vehicleLabel)}_factures.zip`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  return true
}
