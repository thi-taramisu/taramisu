import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { LoadingState } from '@/components/loading/LoadingState'

export function AuthLoading({ label }: { label: string }) {
  const [showSpinner, setShowSpinner] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSpinner(true), 300)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <main className="grid min-h-screen place-items-center">
      <LoadingState label={label}>
        {showSpinner && <LoaderCircle className="size-6 text-muted-foreground motion-safe:animate-spin" />}
      </LoadingState>
    </main>
  )
}
