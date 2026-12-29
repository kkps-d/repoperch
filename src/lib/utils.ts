import { twMerge } from 'tailwind-merge'
import { clsx, type ClassValue } from 'clsx'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function localCommitTime(timestamp: string) {
  const date = new Date(timestamp)
  const twoDigits = (value: number) => String(value).padStart(2, '0')
  const day = [date.getFullYear(), twoDigits(date.getMonth() + 1), twoDigits(date.getDate())]
  const time = [twoDigits(date.getHours()), twoDigits(date.getMinutes())]
  return day.join('-') + ' ' + time.join(':')
}
