import type { ComponentType } from 'react'
import { template as dailyOrdersDigest } from './daily-orders-digest'
import { template as welcome } from './welcome'
import { template as orderReceipt } from './order-receipt'
import { template as activityNotice } from './activity-notice'
import { eventTemplates } from './event-notice'

export interface TemplateEntry {
  component: ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  displayName?: string
  previewData?: Record<string, any>
  /** Fixed recipient — overrides caller-provided recipientEmail when set. */
  to?: string
}

export const TEMPLATES: Record<string, TemplateEntry> = {
  'daily-orders-digest': dailyOrdersDigest,
  welcome,
  'order-receipt': orderReceipt,
  'activity-notice': activityNotice,
  ...eventTemplates,
}
