import { ChevronDown, Globe, LogOut, Moon, Palette, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AppearanceControls } from '@/features/theme/AppearanceControls'
import { setTheme, useTheme } from '@/features/theme/theme'
import { LanguageSelector } from './LanguageSelector'

type AccountMenuProps = { name: string; email?: string | null; onSignOut: () => void }

export function AccountMenu({ name, email, onSignOut }: AccountMenuProps) {
  const { t } = useTranslation()
  const preference = useTheme()
  const initial = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toLocaleUpperCase()
  const avatar = (
    <span
      aria-hidden="true"
      className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-[13px] font-semibold text-primary-foreground"
    >
      {initial}
    </span>
  )
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={name}
          title={name}
          className="size-10 rounded-full xl:w-auto xl:gap-2 xl:pr-2 xl:pl-1"
        >
          {avatar}
          <span className="hidden max-w-36 truncate xl:block">{name}</span>
          <ChevronDown aria-hidden className="hidden text-muted-foreground xl:block" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[95vw] gap-3 rounded-xl p-3">
        <div className="flex items-center gap-3 border-b pb-3">
          {avatar}
          <div className="min-w-0">
            <strong className="block truncate">{name}</strong>
            <p className="truncate text-xs text-muted-foreground">{email}</p>
          </div>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm text-muted-foreground">{t('workspace.appearance')}</legend>
          <div className="flex rounded-lg border bg-background p-1">
            {(['light', 'dark'] as const).map(mode => (
              <Button
                key={mode}
                size="sm"
                className="flex-1"
                variant={preference === mode ? 'secondary' : 'ghost'}
                aria-pressed={preference === mode}
                onClick={() => setTheme(mode)}
              >
                {mode === 'light' ? <Sun /> : <Moon />}
                {t(`workspace.${mode}`)}
              </Button>
            ))}
          </div>
        </fieldset>
        <div className="flex items-center gap-2 [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:space-y-0">
          <Palette className="size-4 shrink-0" />
          <AppearanceControls />
        </div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm">
            <Globe size={16} />
            {t('language')}
          </span>
          <LanguageSelector />
        </div>
        <div className="border-t pt-2">
          <Button variant="ghost" onClick={onSignOut}>
            <LogOut />
            {t('navigation.signOut')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
