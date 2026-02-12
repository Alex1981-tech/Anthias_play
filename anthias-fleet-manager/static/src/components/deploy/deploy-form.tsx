import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  FaTrash,
  FaPen,
  FaImage,
  FaVideo,
  FaGlobe,
  FaFile,
  FaCheck,
  FaTimes,
  FaCloudUploadAlt,
  FaPhotoVideo,
  FaPlus,
  FaExternalLinkAlt,
  FaExpand,
  FaPlay,
  FaSpinner,
  FaExclamationTriangle,
} from 'react-icons/fa'
import Swal from 'sweetalert2'
import { media as mediaApi } from '@/services/api'
import type { MediaFile } from '@/types'

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

function getDomain(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

function FileTypeIcon({ type }: { type: string }) {
  switch (type) {
    case 'image':
      return <FaImage />
    case 'video':
      return <FaVideo />
    case 'web':
      return <FaGlobe />
    default:
      return <FaFile />
  }
}

function FilePreview({ file }: { file: MediaFile }) {
  const thumbUrl = file.thumbnail_file_url
  if (file.file_type === 'image' && file.file) {
    return (
      <img
        src={thumbUrl || file.url}
        alt={file.name}
        style={{
          width: '100%',
          height: '140px',
          objectFit: 'cover',
          borderRadius: '6px 6px 0 0',
        }}
      />
    )
  }
  if (file.file_type === 'video' && file.file) {
    return (
      <div style={{ position: 'relative' }}>
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={file.name}
            style={{
              width: '100%',
              height: '140px',
              objectFit: 'cover',
              borderRadius: '6px 6px 0 0',
              background: '#000',
            }}
          />
        ) : (
          <video
            src={file.url}
            muted
            loop
            playsInline
            preload="metadata"
            className="video-thumb"
            style={{
              width: '100%',
              height: '140px',
              objectFit: 'cover',
              borderRadius: '6px 6px 0 0',
            }}
          />
        )}
        <div
          className="video-play-icon"
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            background: 'rgba(0,0,0,0.5)',
            borderRadius: '50%',
            width: '36px',
            height: '36px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            transition: 'opacity 0.2s',
          }}
        >
          <FaPlay style={{ color: '#fff', fontSize: '0.8rem', marginLeft: '2px' }} />
        </div>
      </div>
    )
  }
  // Web page with thumbnail
  if (file.file_type === 'web' && file.thumbnail_url) {
    return (
      <div style={{ position: 'relative' }}>
        <img
          src={file.thumbnail_url}
          alt={file.name}
          style={{
            width: '100%',
            height: '140px',
            objectFit: 'cover',
            borderRadius: '6px 6px 0 0',
          }}
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = 'none'
            const parent = (e.target as HTMLImageElement).parentElement
            if (parent) parent.classList.add('thumb-fallback')
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: '4px',
            right: '4px',
            background: 'rgba(13,110,253,0.85)',
            borderRadius: '4px',
            padding: '1px 6px',
            fontSize: '0.6rem',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            gap: '3px',
          }}
        >
          <FaGlobe style={{ fontSize: '0.5rem' }} />
          {getDomain(file.source_url || '')}
        </div>
      </div>
    )
  }
  // Web page without thumbnail — show favicon + domain
  if (file.file_type === 'web') {
    const domain = getDomain(file.source_url || '')
    return (
      <div
        className="d-flex flex-column align-items-center justify-content-center"
        style={{
          width: '100%',
          height: '140px',
          background: 'linear-gradient(135deg, #e8f4fd 0%, #d0e8f7 100%)',
          borderRadius: '6px 6px 0 0',
        }}
      >
        <img
          src={`https://www.google.com/s2/favicons?domain=${domain}&sz=64`}
          alt=""
          style={{ width: '48px', height: '48px', marginBottom: '6px' }}
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = 'none'
          }}
        />
        <small
          className="fw-medium text-truncate px-2"
          style={{ fontSize: '0.7rem', color: '#0d6efd', maxWidth: '100%' }}
        >
          {domain}
        </small>
      </div>
    )
  }
  return (
    <div
      className="d-flex flex-column align-items-center justify-content-center"
      style={{
        width: '100%',
        height: '140px',
        backgroundColor: 'var(--bs-gray-200)',
        borderRadius: '6px 6px 0 0',
        fontSize: '2.5rem',
        color: 'var(--bs-gray-500)',
      }}
    >
      <FileTypeIcon type={file.file_type} />
    </div>
  )
}

/* ===== Preview Modal ===== */

function PreviewModal({
  file,
  onClose,
}: {
  file: MediaFile | null
  onClose: () => void
}) {
  const { t } = useTranslation()

  if (!file) return null

  return (
    <div
      className="modal d-block"
      tabIndex={-1}
      style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}
      onClick={onClose}
    >
      <div
        className="modal-dialog modal-lg modal-dialog-centered"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content" style={{ borderRadius: '12px', overflow: 'hidden' }}>
          <div className="modal-header py-2 px-3">
            <h6 className="modal-title d-flex align-items-center gap-2 mb-0">
              <FileTypeIcon type={file.file_type} />
              <span className="text-truncate" style={{ maxWidth: '400px' }}>
                {file.name}
              </span>
            </h6>
            <div className="d-flex align-items-center gap-2">
              {file.source_url && (
                <a
                  href={file.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm btn-outline-primary py-0"
                  title={t('content.openUrl')}
                >
                  <FaExternalLinkAlt style={{ fontSize: '0.7rem' }} />
                </a>
              )}
              <button type="button" className="btn-close" onClick={onClose} />
            </div>
          </div>
          <div
            className="modal-body p-0 d-flex align-items-center justify-content-center"
            style={{ minHeight: '300px', maxHeight: '75vh', backgroundColor: '#1a1a1a' }}
          >
            {file.file_type === 'image' && file.url && (
              <img
                src={file.url}
                alt={file.name}
                style={{ maxWidth: '100%', maxHeight: '75vh', objectFit: 'contain' }}
              />
            )}
            {file.file_type === 'video' && file.url && (
              <video
                src={file.url}
                controls
                autoPlay
                style={{ maxWidth: '100%', maxHeight: '75vh' }}
              />
            )}
            {file.file_type === 'web' && file.source_url && (
              <iframe
                src={file.source_url}
                title={file.name}
                style={{
                  width: '100%',
                  height: '75vh',
                  border: 'none',
                  backgroundColor: '#fff',
                }}
              />
            )}
            {file.file_type === 'other' && (
              <div className="text-center text-white p-5">
                <FaFile size={64} className="mb-3" style={{ opacity: 0.5 }} />
                <p>{t('content.noPreview')}</p>
                {file.url && (
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-outline-light btn-sm"
                  >
                    {t('content.download')}
                  </a>
                )}
              </div>
            )}
          </div>
          <div className="modal-footer py-2 px-3">
            <small className="text-muted me-auto">
              {file.file_size > 0 && formatFileSize(file.file_size)}
              {file.file_size > 0 && ' · '}
              {file.file_type.toUpperCase()}
            </small>
            <button type="button" className="btn btn-sm btn-secondary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ===== Content Page ===== */

const ContentPage: React.FC = () => {
  const { t } = useTranslation()

  const [files, setFiles] = useState<MediaFile[]>([])
  const [loadingFiles, setLoadingFiles] = useState(true)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [previewFile, setPreviewFile] = useState<MediaFile | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Add URL form
  const [newUrl, setNewUrl] = useState('')
  const [newUrlName, setNewUrlName] = useState('')
  const [addingUrl, setAddingUrl] = useState(false)

  const loadFiles = useCallback(async () => {
    try {
      const data = await mediaApi.list()
      setFiles(data)
    } catch {
      // silently fail
    } finally {
      setLoadingFiles(false)
    }
  }, [])

  useEffect(() => {
    loadFiles()
  }, [loadFiles])

  // Auto-refresh while any file is processing
  useEffect(() => {
    const hasProcessing = files.some((f) => f.processing_status === 'processing')
    if (!hasProcessing) return
    const interval = setInterval(() => loadFiles(), 3000)
    return () => clearInterval(interval)
  }, [files, loadFiles])

  // Close modal on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && previewFile) setPreviewFile(null)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [previewFile])

  // --- Upload handlers ---

  const handleUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i]
      setUploadProgress(0)
      try {
        await mediaApi.upload(file, file.name, (pct) => setUploadProgress(pct))
        Swal.fire({
          icon: 'success',
          title: t('common.success'),
          text: t('content.fileUploaded'),
          timer: 1500,
          showConfirmButton: false,
        })
      } catch (err) {
        const msg = String(err)
        if (msg.toLowerCase().includes('already exists')) {
          Swal.fire({
            icon: 'info',
            title: t('content.duplicateTitle'),
            text: t('content.duplicateText', { name: file.name }),
            timer: 3000,
            showConfirmButton: false,
          })
        } else {
          Swal.fire({
            icon: 'error',
            title: t('common.error'),
            text: msg,
          })
        }
      } finally {
        setUploadProgress(null)
      }
    }
    loadFiles()
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    handleUpload(e.dataTransfer.files)
  }

  // --- Add URL handler ---

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newUrl) return
    setAddingUrl(true)
    try {
      await mediaApi.addUrl(newUrl, newUrlName || undefined)
      setNewUrl('')
      setNewUrlName('')
      loadFiles()
      Swal.fire({
        icon: 'success',
        title: t('common.success'),
        text: t('content.urlAdded'),
        timer: 1500,
        showConfirmButton: false,
      })
    } catch (err) {
      const msg = String(err)
      if (msg.toLowerCase().includes('already exists')) {
        Swal.fire({
          icon: 'info',
          title: t('content.duplicateTitle'),
          text: t('content.duplicateText', { name: newUrlName || newUrl }),
          timer: 3000,
          showConfirmButton: false,
        })
      } else {
        Swal.fire({ icon: 'error', title: t('common.error'), text: msg })
      }
    } finally {
      setAddingUrl(false)
    }
  }

  // --- Rename / Delete ---

  const handleRenameStart = (e: React.MouseEvent, file: MediaFile) => {
    e.stopPropagation()
    setEditingId(file.id)
    setEditName(file.name)
  }

  const handleRenameSave = async (id: string) => {
    try {
      await mediaApi.rename(id, editName)
      setEditingId(null)
      loadFiles()
    } catch (err) {
      Swal.fire({ icon: 'error', title: t('common.error'), text: String(err) })
    }
  }

  const handleDelete = async (e: React.MouseEvent, file: MediaFile) => {
    e.stopPropagation()
    const result = await Swal.fire({
      icon: 'warning',
      title: t('common.confirm'),
      text: t('content.confirmDelete'),
      showCancelButton: true,
      confirmButtonText: t('common.delete'),
      cancelButtonText: t('common.cancel'),
      confirmButtonColor: '#dc3545',
    })
    if (result.isConfirmed) {
      try {
        await mediaApi.delete(file.id)
        loadFiles()
        Swal.fire({
          icon: 'success',
          title: t('content.deleted'),
          timer: 1200,
          showConfirmButton: false,
        })
      } catch (err) {
        Swal.fire({ icon: 'error', title: t('common.error'), text: String(err) })
      }
    }
  }

  const fileCount = files.filter((f) => f.file).length
  const urlCount = files.filter((f) => f.source_url).length

  return (
    <div>
      <div className="fm-page-header">
        <div>
          <h1 className="page-title">
            <FaPhotoVideo className="page-icon" />
            {t('content.title')}
          </h1>
          <p className="page-subtitle">{t('content.subtitle')}</p>
        </div>
      </div>

      {/* ===== TOP: Upload + Add URL (equal width & height) ===== */}
      <div className="row g-4 mb-4" style={{ alignItems: 'stretch' }}>
        {/* Upload files */}
        <div className="col-lg-6 d-flex">
          <div className="fm-card fm-card-accent d-flex flex-column w-100">
            <div className="fm-card-header">
              <h5 className="card-title">{t('content.uploadFiles')}</h5>
            </div>
            <div className="fm-card-body d-flex flex-column flex-grow-1">
              <div
                className={`border border-2 border-dashed rounded p-4 text-center d-flex flex-column align-items-center justify-content-center flex-grow-1 ${
                  dragOver ? 'border-primary bg-light' : 'border-secondary'
                }`}
                style={{ cursor: 'pointer', transition: 'all 0.2s', minHeight: '160px' }}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragOver(true)
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <FaCloudUploadAlt
                  size={40}
                  className="text-muted mb-2"
                />
                <p className="mb-1 fw-medium">
                  {dragOver ? t('content.dropzoneActive') : t('content.dropzone')}
                </p>
                <small className="text-muted">
                  {t('content.supportedFormats')}
                </small>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => handleUpload(e.target.files)}
              />

              {uploadProgress !== null && (
                <div className="mt-3">
                  <div className="d-flex justify-content-between mb-1">
                    <small>{t('content.uploading')}</small>
                    <small>{uploadProgress}%</small>
                  </div>
                  <div className="progress" style={{ height: '6px' }}>
                    <div
                      className="progress-bar"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Add URL */}
        <div className="col-lg-6 d-flex">
          <div className="fm-card fm-card-accent-purple d-flex flex-column w-100">
            <div className="fm-card-header">
              <h5 className="card-title">{t('content.addWebPage')}</h5>
            </div>
            <div className="fm-card-body d-flex flex-column flex-grow-1">
              <form onSubmit={handleAddUrl} className="d-flex flex-column flex-grow-1">
                <div className="mb-3">
                  <label className="form-label fw-semibold">
                    {t('content.urlLabel')}
                  </label>
                  <input
                    type="url"
                    className="form-control"
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="https://example.com/page.html"
                    required
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">
                    {t('content.nameLabel')}
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    value={newUrlName}
                    onChange={(e) => setNewUrlName(e.target.value)}
                    placeholder={t('content.namePlaceholder')}
                  />
                </div>
                <div className="mt-auto">
                  <button
                    type="submit"
                    className="fm-btn-primary w-100"
                    disabled={addingUrl || !newUrl}
                  >
                    <FaPlus />
                    {addingUrl ? t('common.loading') : t('content.addUrl')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* ===== CONTENT LIBRARY ===== */}
      <div className="fm-card fm-card-accent">
        <div className="fm-card-header">
          <h5 className="card-title">
            {t('content.library')}
            <span className="badge bg-secondary ms-2" style={{ fontSize: '0.7rem' }}>
              {files.length}
            </span>
          </h5>
          {files.length > 0 && (
            <div className="card-actions">
              <span className="badge bg-info me-1">
                <FaFile style={{ fontSize: '0.6rem' }} /> {fileCount}
              </span>
              <span className="badge bg-primary">
                <FaGlobe style={{ fontSize: '0.6rem' }} /> {urlCount}
              </span>
            </div>
          )}
        </div>
        <div className="fm-card-body">
          {loadingFiles ? (
            <p className="text-muted text-center">{t('common.loading')}</p>
          ) : files.length === 0 ? (
            <div className="text-center py-4">
              <FaPhotoVideo size={48} className="text-muted mb-3" style={{ display: 'block', margin: '0 auto' }} />
              <p className="text-muted mb-0">{t('content.empty')}</p>
              <small className="text-muted">{t('content.emptyHint')}</small>
            </div>
          ) : (
            <div className="row g-3">
              {files.map((file) => (
                <div key={file.id} className="col-6 col-md-4 col-lg-3">
                  <div
                    className="card h-100"
                    style={{ cursor: 'pointer', transition: 'all 0.15s' }}
                    onClick={() => {
                      if (editingId !== file.id && file.processing_status !== 'processing') setPreviewFile(file)
                    }}
                    onMouseEnter={(e) => {
                      const card = e.currentTarget
                      card.style.transform = 'translateY(-2px)'
                      card.style.boxShadow = '0 4px 12px rgba(0,0,0,0.15)'
                      // Play video thumbnail
                      const video = card.querySelector<HTMLVideoElement>('.video-thumb')
                      if (video) {
                        video.play().catch(() => {})
                        const playIcon = card.querySelector<HTMLElement>('.video-play-icon')
                        if (playIcon) playIcon.style.opacity = '0'
                      }
                      // Show expand overlay
                      const overlay = card.querySelector<HTMLElement>('.preview-overlay')
                      if (overlay) overlay.style.opacity = '1'
                    }}
                    onMouseLeave={(e) => {
                      const card = e.currentTarget
                      card.style.transform = ''
                      card.style.boxShadow = ''
                      // Pause video thumbnail
                      const video = card.querySelector<HTMLVideoElement>('.video-thumb')
                      if (video) {
                        video.pause()
                        video.currentTime = 0
                        const playIcon = card.querySelector<HTMLElement>('.video-play-icon')
                        if (playIcon) playIcon.style.opacity = '1'
                      }
                      // Hide expand overlay
                      const overlay = card.querySelector<HTMLElement>('.preview-overlay')
                      if (overlay) overlay.style.opacity = '0'
                    }}
                  >
                    <div style={{ position: 'relative' }}>
                      <FilePreview file={file} />
                      <div
                        className="preview-overlay"
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          right: 0,
                          bottom: 0,
                          background: 'rgba(0,0,0,0.3)',
                          borderRadius: '6px 6px 0 0',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          opacity: 0,
                          transition: 'opacity 0.2s',
                          pointerEvents: 'none',
                        }}
                      >
                        <FaExpand style={{ color: '#fff', fontSize: '1.5rem' }} />
                      </div>
                      {file.processing_status === 'processing' && (
                        <div
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            right: 0,
                            bottom: 0,
                            background: 'rgba(0,0,0,0.6)',
                            borderRadius: '6px 6px 0 0',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            zIndex: 2,
                          }}
                        >
                          <FaSpinner
                            style={{ color: '#fff', fontSize: '1.5rem', animation: 'fm-spin 1s linear infinite' }}
                          />
                          <small style={{ color: '#fff', fontSize: '0.7rem', fontWeight: 500 }}>
                            {t('content.converting')}
                          </small>
                        </div>
                      )}
                      {file.processing_status === 'failed' && (
                        <div
                          style={{
                            position: 'absolute',
                            top: '6px',
                            right: '6px',
                            background: '#dc3545',
                            borderRadius: '4px',
                            padding: '2px 8px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            zIndex: 2,
                          }}
                        >
                          <FaExclamationTriangle style={{ color: '#fff', fontSize: '0.65rem' }} />
                          <small style={{ color: '#fff', fontSize: '0.65rem', fontWeight: 500 }}>
                            {t('content.conversionFailed')}
                          </small>
                        </div>
                      )}
                    </div>
                    <div className="card-body p-2">
                      {editingId === file.id ? (
                        <div className="d-flex gap-1" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleRenameSave(file.id)
                              if (e.key === 'Escape') setEditingId(null)
                            }}
                            autoFocus
                          />
                          <button
                            className="btn btn-sm btn-success"
                            onClick={() => handleRenameSave(file.id)}
                          >
                            <FaCheck />
                          </button>
                          <button
                            className="btn btn-sm btn-secondary"
                            onClick={() => setEditingId(null)}
                          >
                            <FaTimes />
                          </button>
                        </div>
                      ) : (
                        <div
                          className="fw-medium text-truncate"
                          style={{ fontSize: '0.8rem' }}
                          title={file.name}
                        >
                          {file.name}
                        </div>
                      )}
                      <div
                        className="d-flex align-items-center gap-1 mt-1"
                        style={{ fontSize: '0.7rem' }}
                      >
                        <FileTypeIcon type={file.file_type} />
                        {file.file_size > 0 ? (
                          <span className="text-muted">
                            {formatFileSize(file.file_size)}
                          </span>
                        ) : file.source_url ? (
                          <span className="text-muted">
                            {getDomain(file.source_url)}
                          </span>
                        ) : (
                          <span className="text-muted">
                            {file.file_type.toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="d-flex gap-1 mt-2" onClick={(e) => e.stopPropagation()}>
                        {file.source_url && (
                          <a
                            href={file.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-sm btn-outline-primary py-0 px-1"
                            title={t('content.openUrl')}
                          >
                            <FaExternalLinkAlt style={{ fontSize: '0.65rem' }} />
                          </a>
                        )}
                        <button
                          className="btn btn-sm btn-outline-secondary py-0 px-1"
                          title={t('content.rename')}
                          onClick={(e) => handleRenameStart(e, file)}
                        >
                          <FaPen style={{ fontSize: '0.65rem' }} />
                        </button>
                        <button
                          className="btn btn-sm btn-outline-danger py-0 px-1"
                          title={t('common.delete')}
                          onClick={(e) => handleDelete(e, file)}
                        >
                          <FaTrash style={{ fontSize: '0.65rem' }} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Preview Modal */}
      <PreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  )
}

export default ContentPage
