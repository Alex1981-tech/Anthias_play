import { useTranslation } from 'react-i18next'

export const LanguagePicker = () => {
  const { t, i18n } = useTranslation()

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    i18n.changeLanguage(e.target.value)
  }

  return (
    <div className="mt-4">
      <label className="small text-secondary">
        <small>{t('settings.language')}</small>
      </label>
      <select
        className="form-control shadow-none form-select"
        value={i18n.language}
        onChange={handleChange}
      >
        <option value="en">{t('languages.en')}</option>
        <option value="uk">{t('languages.uk')}</option>
      </select>
    </div>
  )
}
