import { Injectable } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'

type DeliveryState = 'sent' | 'skipped' | 'failed'

interface DeliveryStatus {
  sms: DeliveryState
  call: DeliveryState
  emailDelivery: DeliveryState
  errors: string[]
}

interface ContactDelivery extends DeliveryStatus {
  contactId: string
  name: string
  phone: string
  email?: string | null
}

@Injectable()
export class EmergencyNotifierService {
  constructor(private prisma: PrismaService) {}

  async notifySosContacts(data: {
    sessionId: string
    walkerId: string
    walkerName?: string
    latitude?: number
    longitude?: number
  }): Promise<ContactDelivery[]> {
    const contacts = await this.prisma.emergencyContact.findMany({
      where: { userId: data.walkerId },
      orderBy: { createdAt: 'asc' },
    })

    const locationUrl = this.locationUrl(data.latitude, data.longitude)
    const message = [
      `SafePath SOS: ${data.walkerName ?? 'A walker'} triggered an emergency alert.`,
      locationUrl ? `Location: ${locationUrl}` : 'Open SafePath to view the latest session location.',
      `Session: ${data.sessionId}`,
    ].join(' ')

    return Promise.all(
      contacts.map(async (contact) => {
        const status: ContactDelivery = {
          contactId: contact.id,
          name: contact.name,
          phone: contact.phone,
          email: contact.email,
          sms: 'skipped',
          call: 'skipped',
          emailDelivery: 'skipped',
          errors: [],
        }

        status.sms = await this.sendTwilioSms(contact.phone, message, status.errors)

        if (process.env.ENABLE_SOS_CALLS === 'true') {
          status.call = await this.placeTwilioCall(contact.phone, data.walkerName, locationUrl, status.errors)
        }

        if (contact.email) {
          status.emailDelivery = await this.sendResendEmail(contact.email, data.walkerName, message, status.errors)
        }

        return status
      }),
    )
  }

  private async sendTwilioSms(to: string, body: string, errors: string[]): Promise<DeliveryState> {
    const accountSid = process.env.TWILIO_ACCOUNT_SID
    const authToken = process.env.TWILIO_AUTH_TOKEN
    const from = process.env.TWILIO_FROM_NUMBER
    if (!accountSid || !authToken || !from) return 'skipped'

    try {
      const params = new URLSearchParams({ To: to, From: from, Body: body })
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params,
      })

      if (!res.ok) {
        errors.push(`SMS failed: ${await this.providerError(res)}`)
        return 'failed'
      }
      return 'sent'
    } catch (error) {
      errors.push(`SMS failed: ${this.errorMessage(error)}`)
      return 'failed'
    }
  }

  private async placeTwilioCall(
    to: string,
    walkerName: string | undefined,
    locationUrl: string | null,
    errors: string[],
  ): Promise<DeliveryState> {
    const accountSid = process.env.TWILIO_ACCOUNT_SID
    const authToken = process.env.TWILIO_AUTH_TOKEN
    const from = process.env.TWILIO_FROM_NUMBER
    if (!accountSid || !authToken || !from) return 'skipped'

    try {
      const spokenLocation = locationUrl ? ` Location link has been sent by text message.` : ''
      const twiml = `<Response><Say>SafePath emergency alert. ${walkerName ?? 'A walker'} triggered S O S.${spokenLocation}</Say></Response>`
      const params = new URLSearchParams({ To: to, From: from, Twiml: twiml })
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params,
      })

      if (!res.ok) {
        errors.push(`Call failed: ${await this.providerError(res)}`)
        return 'failed'
      }
      return 'sent'
    } catch (error) {
      errors.push(`Call failed: ${this.errorMessage(error)}`)
      return 'failed'
    }
  }

  private async sendResendEmail(
    to: string,
    walkerName: string | undefined,
    message: string,
    errors: string[],
  ): Promise<DeliveryState> {
    const apiKey = process.env.RESEND_API_KEY
    const from = process.env.EMERGENCY_EMAIL_FROM
    if (!apiKey || !from) return 'skipped'

    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to,
          subject: `SafePath SOS alert${walkerName ? ` for ${walkerName}` : ''}`,
          text: message,
        }),
      })

      if (!res.ok) {
        errors.push(`Email failed: ${await this.providerError(res)}`)
        return 'failed'
      }
      return 'sent'
    } catch (error) {
      errors.push(`Email failed: ${this.errorMessage(error)}`)
      return 'failed'
    }
  }

  private locationUrl(latitude?: number, longitude?: number) {
    if (latitude === undefined || longitude === undefined) return null
    return `https://maps.google.com/?q=${latitude},${longitude}`
  }

  private async providerError(res: Response) {
    const text = await res.text().catch(() => '')
    return `${res.status} ${res.statusText}${text ? ` - ${text.slice(0, 300)}` : ''}`
  }

  private errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error)
  }
}
