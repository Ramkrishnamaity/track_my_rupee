"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowDown, Check, Send, Sparkles } from "lucide-react"
import { toast } from "sonner"

import { CATEGORY_TYPE } from "@/api/category.apis"
import {
  PAYMENT_METHOD_LABEL,
  createTransaction,
  parseTransaction,
  type ParsedTransaction,
} from "@/api/transaction.apis"
import { LoadingButton } from "@/components/app/loading-button"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { ApiError } from "@/lib/api"
import { formatDate, formatINR, formatTime, localNow } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Header "Quick add" button + popup: type a transaction like you'd say it, review, save. */
export function QuickAddDialog() {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          aria-label="Quick add"
          className="h-10 rounded-xl border-0 bg-linear-to-r from-brand-from to-brand-to px-3 text-white shadow-md shadow-primary/25 hover:opacity-90 sm:px-4"
        >
          <Sparkles />
          <span className="hidden sm:inline">Quick add</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="rounded-2xl sm:max-w-lg">
        {/* Mounted fresh on every open, so it starts empty each time. */}
        {open && <QuickAddForm onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

// The server reads the text with Gemini into a draft (nothing saved); Save adds it like the manual form.
function QuickAddForm({ onDone }: { onDone: () => void }) {
  const router = useRouter()
  const [text, setText] = useState("")
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<ParsedTransaction | null>(null)
  const [error, setError] = useState<string>()
  // Ignores a reply that arrives after the text was changed or read again.
  const readId = useRef(0)

  async function read() {
    if (!text.trim() || reading) return
    const id = ++readId.current
    setReading(true)
    setResult(null)
    setError(undefined)
    try {
      const { data } = await parseTransaction({ text, ...localNow() })
      if (id === readId.current) setResult(data ?? null)
    } catch (err) {
      if (id === readId.current) setError(err instanceof ApiError ? err.message : "Couldn't read that")
    } finally {
      if (id === readId.current) setReading(false)
    }
  }

  async function save() {
    if (!result) return
    setSaving(true)
    setError(undefined)
    try {
      const { type, categoryId, paymentMethod, title, amount, date, time } = result
      const { message } = await createTransaction({
        type,
        categoryId,
        paymentMethod,
        title,
        amount,
        date,
        time,
      })
      toast.success(message)
      onDone()
      router.refresh() // reload lists, totals and budgets (updated on the server)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save the transaction")
    } finally {
      setSaving(false)
    }
  }

  const income = result?.type === CATEGORY_TYPE.income
  const fields = result && [
    {
      label: "Amount",
      value: `${income ? "+" : "−"}${formatINR(result.amount)}`,
      className: cn("amount font-semibold", income ? "text-income" : "text-expense"),
    },
    { label: "Category", value: result.categoryName },
    { label: income ? "Received via" : "Paid via", value: PAYMENT_METHOD_LABEL[result.paymentMethod] },
    { label: "Date", value: formatDate(result.date) },
    { label: "Time", value: formatTime(result.time) },
    { label: "Note", value: result.title },
  ]

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-lg">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <Sparkles className="size-4" />
          </span>
          Quick add
        </DialogTitle>
        <DialogDescription>Type it like you&apos;d say it</DialogDescription>
      </DialogHeader>

      <form
        className="relative flex"
        onSubmit={(e) => {
          e.preventDefault()
          read()
        }}
      >
        <label className="sr-only" htmlFor="quick-add">
          Describe a transaction
        </label>
        <textarea
          id="quick-add"
          rows={3}
          autoFocus
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            // The shown details no longer match the text; a reply still on its way is ignored.
            readId.current++
            setReading(false)
            setResult(null)
            setError(undefined)
          }}
          onKeyDown={(e) => {
            // Enter reads the text, Shift+Enter adds a new line.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              read()
            }
          }}
          placeholder="e.g. Spent 250 on lunch at Swiggy yesterday"
          className="min-h-24 w-full resize-none rounded-xl border bg-background px-3 py-2.5 pr-12 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
        />
        <Button
          type="submit"
          size="icon"
          className="absolute right-2 bottom-2 size-8 rounded-lg"
          disabled={!text.trim() || reading}
          aria-label="Read"
        >
          {reading ? <Spinner /> : <Send />}
        </Button>
      </form>

      {reading && (
        <p
          className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground"
          aria-live="polite"
        >
          <Sparkles className="size-4 animate-pulse text-primary" /> Understanding…
        </p>
      )}

      {fields && (
        <div className="grid gap-4 animate-in fade-in-0 slide-in-from-top-1 duration-300">
          <div className="flex justify-center text-muted-foreground">
            <ArrowDown className="size-4" />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {fields.map((f) => (
              <div key={f.label} className="min-w-0 rounded-2xl bg-muted/60 px-3.5 py-3">
                <p className="text-[11px] text-muted-foreground">{f.label}</p>
                <p className={cn("mt-0.5 truncate font-medium", f.className)}>{f.value}</p>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl bg-income/10 px-4 py-3 text-sm">
            <span className="flex items-center gap-2 font-medium text-income">
              <Check className="size-4" /> Looks right? Save in one tap
            </span>
            <LoadingButton
              size="sm"
              className="rounded-full bg-income px-4 text-income-foreground hover:bg-income/90"
              loading={saving}
              loadingText="Saving…"
              onClick={save}
            >
              Save
            </LoadingButton>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
