"use client"

import { useEffect, useId, useMemo, useRef, useState } from "react"
import { Label } from "@/components/ui/label"

export function SearchableSelect({
    label,
    placeholder,
    searchPlaceholder,
    items,
    value,
    onChange,
    hint,
    required,
    disabled,
    inputClassName,
}: {
    label: string
    placeholder: string
    searchPlaceholder: string
    items: { id: string; label: string }[]
    value: string
    onChange: (value: string) => void
    hint?: string
    required?: boolean
    disabled?: boolean
    inputClassName?: string
}) {
    const [search, setSearch] = useState("")
    const [open, setOpen] = useState(false)
    const [activeIndex, setActiveIndex] = useState(0)
    const wrapperRef = useRef<HTMLDivElement>(null)
    const inputRef = useRef<HTMLInputElement>(null)
    const buttonRef = useRef<HTMLButtonElement>(null)
    const listboxId = useId()

    const filtered = useMemo(() => {
        if (!search.trim()) return items
        const q = search.toLowerCase()
        return items.filter(item => item.label.toLowerCase().includes(q))
    }, [items, search])

    const selectedLabel = items.find(item => item.id === value)?.label || ""

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) setOpen(false)
        }
        document.addEventListener("mousedown", handleClickOutside)
        return () => document.removeEventListener("mousedown", handleClickOutside)
    }, [])

    function selectItem(id: string) {
        onChange(id)
        setOpen(false)
        setSearch("")
        buttonRef.current?.focus()
    }

    function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
        if (e.key === "ArrowDown") {
            e.preventDefault()
            setActiveIndex(prev => (filtered.length ? Math.min(prev + 1, filtered.length - 1) : 0))
        } else if (e.key === "ArrowUp") {
            e.preventDefault()
            setActiveIndex(prev => Math.max(prev - 1, 0))
        } else if (e.key === "Enter") {
            if (filtered[activeIndex]) {
                e.preventDefault()
                selectItem(filtered[activeIndex].id)
            }
        } else if (e.key === "Escape") {
            e.preventDefault()
            setOpen(false)
            buttonRef.current?.focus()
        }
    }

    const btnClass = inputClassName || "flex h-11 w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-left text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:ring-blue-950"
    const activeOption = filtered[activeIndex]

    return (
        <div className="space-y-2" ref={wrapperRef}>
            <Label>
                {label}
                {required && <span className="ml-1 text-rose-500">*</span>}
            </Label>
            <div className="relative">
                <button
                    ref={buttonRef}
                    type="button"
                    disabled={disabled}
                    role="combobox"
                    aria-expanded={open}
                    aria-haspopup="listbox"
                    aria-controls={listboxId}
                    aria-required={required}
                    onClick={() => {
                        if (disabled) return
                        const next = !open
                        setOpen(next)
                        if (next) {
                            setActiveIndex(0)
                            setTimeout(() => inputRef.current?.focus(), 0)
                        }
                    }}
                    onKeyDown={e => {
                        if ((e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") && !open && !disabled) {
                            e.preventDefault()
                            setActiveIndex(0)
                            setOpen(true)
                            setTimeout(() => inputRef.current?.focus(), 0)
                        }
                    }}
                    className={btnClass}
                >
                    <span className={selectedLabel ? "truncate" : "truncate text-slate-400"}>{selectedLabel || placeholder}</span>
                    <svg className="h-4 w-4 shrink-0 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                </button>
                {open && (
                    <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
                        <div className="border-b border-slate-100 p-2 dark:border-slate-800">
                            <input
                                ref={inputRef}
                                type="text"
                                value={search}
                                onChange={e => { setSearch(e.target.value); setActiveIndex(0) }}
                                onKeyDown={handleSearchKeyDown}
                                placeholder={searchPlaceholder}
                                aria-label={searchPlaceholder}
                                aria-activedescendant={activeOption ? `${listboxId}-${activeOption.id}` : undefined}
                                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                            />
                        </div>
                        <div id={listboxId} role="listbox" className="max-h-48 overflow-y-auto">
                            {!filtered.length && <p className="px-3 py-3 text-center text-xs text-slate-400">No matches found</p>}
                            {filtered.map((item, idx) => {
                                const isActive = idx === activeIndex
                                const isSelected = item.id === value
                                return (
                                    <button
                                        key={item.id}
                                        id={`${listboxId}-${item.id}`}
                                        type="button"
                                        role="option"
                                        aria-selected={isSelected}
                                        onMouseEnter={() => setActiveIndex(idx)}
                                        onClick={() => selectItem(item.id)}
                                        className={`block w-full px-3 py-2.5 text-left text-sm ${isSelected ? "bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300" : isActive ? "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white" : "text-slate-700 dark:text-slate-200"}`}
                                    >
                                        {item.label}
                                    </button>
                                )
                            })}
                        </div>
                    </div>
                )}
            </div>
            {hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
    )
}
