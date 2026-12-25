import type { Address, Booking, Reason } from '../../shared/domain'

export interface Ndr {
  awb: string
  ndr_id: string
  brand: string
  customer: { name: string; phone: string; preferred_language: string | null }
  address: { city: string; pincode: string; line1: string }
  payment_mode: string
  cod_amount: number
  attempt_no: number
  attempted_at: string
  reason_code: Reason
  courier_remark: string
  status?: 'open' | 'closed'
}
export interface Page {
  data: Ndr[]
  page: number
  per_page: number
  total: number
  next_page: number | null
}
export interface Shipment {
  awb: string
  status: string
  next_attempt: Omit<Booking, 'note'> | null
  opted_out: boolean
  payment_mode: string
  address: Partial<Address>
  timeline: { at: string; event: string; detail: string }[]
}
export interface Evidence {
  event: string
  at: string
  status: string
  paymentMode: string
  count: number
}
