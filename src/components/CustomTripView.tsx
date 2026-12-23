import { FormEvent, useState } from 'react';
import { CheckCircle2, MessageCircle } from 'lucide-react';

const FAQS = [
  {
    q: 'How do I confirm my seat after booking?',
    a: 'If you pay by bank transfer, submit your transaction ID during checkout or inside My Bookings. Once our team verifies the transfer, your booking status changes to Confirmed and your QR voucher updates.',
  },
  {
    q: 'Can I book a trip without creating an account?',
    a: 'Yes. Guest checkout is supported for every package. Save your Booking ID (TRV-2027-XXXXXX) and email address to look up your reservation or print your voucher anytime.',
  },
  {
    q: 'Do you accept partial advance payments?',
    a: 'Yes. On checkout you can choose to reserve with a 30% advance payment and settle the remaining balance before your departure date.',
  },
  {
    q: 'Are separate family and group accommodations available?',
    a: 'Yes. Choose Family Room, Couple / Private Room, Separate Male Sharing, or Separate Female Sharing right inside the booking form.',
  },
  {
    q: 'What is your cancellation and refund policy?',
    a: 'Each package lists its exact refund window. Standard northern-area tours allow free cancellation 7–10 days before departure and 50% refund up to 5 days prior.',
  },
];

export function CustomTripView() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [destinationPref, setDestinationPref] = useState('Hunza & Skardu');
  const [travellers, setTravellers] = useState(4);
  const [budgetPkr, setBudgetPkr] = useState(180000);
  const [travelDate, setTravelDate] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          phone,
          type: 'custom_trip',
          destinationPref,
          travellers,
          budgetPkr,
          travelDate,
          message,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send request.');
      setSubmitted(true);
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="py-12 md:py-16">
      <div className="max-w-[1100px] mx-auto px-5 md:px-8 space-y-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
          <div className="lg:col-span-5 space-y-6">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-ink [text-wrap:balance]">
              Plan a private or custom Pakistan itinerary.
            </h1>
            <p className="text-[15px] text-ink-secondary leading-relaxed">
              Traveling with family, a corporate retreat, or international guests? Share your dates, pickup city, and preferred valleys—we will build a tailored PKR or USD quote.
            </p>

            <div className="pt-5 border-t border-line space-y-4 text-sm">
              <div>
                <p className="text-ink-muted">Islamabad Office</p>
                <p className="text-ink font-medium">Blue Area, F-6/1, Islamabad, Pakistan</p>
              </div>
              <div>
                <p className="text-ink-muted">Support Hours</p>
                <p className="text-ink">Mon – Sat, 9:00 AM – 8:00 PM PKT</p>
              </div>
              <a
                href="https://wa.me/923001234567"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-ink bg-surface border border-line hover:bg-surface-muted rounded-md transition-colors min-h-[42px]"
              >
                <MessageCircle className="w-4 h-4 text-accent" aria-hidden="true" />
                <span>Chat on WhatsApp</span>
              </a>
            </div>
          </div>

          <div className="lg:col-span-7">
            {submitted ? (
              <div className="p-8 bg-surface border border-line rounded-lg space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <h2 className="text-xl font-semibold text-ink">Custom trip request saved</h2>
                    <p className="text-sm text-ink-secondary leading-relaxed">
                      Thank you, {name}. Our trip specialists have received your request and will review it in the admin queue shortly.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSubmitted(false)}
                  className="px-4 py-2 text-sm font-medium text-ink bg-surface-muted hover:bg-line/70 rounded-md cursor-pointer"
                >
                  Submit Another Request
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="p-6 sm:p-8 bg-surface border border-line rounded-lg space-y-5">
                {error && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">{error}</div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="ct-name" className="block text-sm font-medium text-ink">Full name</label>
                    <input id="ct-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ct-email" className="block text-sm font-medium text-ink">Email</label>
                    <input id="ct-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ct-phone" className="block text-sm font-medium text-ink">WhatsApp / Phone</label>
                    <input id="ct-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+92 300 0000000" className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ct-dest" className="block text-sm font-medium text-ink">Preferred destination</label>
                    <input id="ct-dest" type="text" value={destinationPref} onChange={(e) => setDestinationPref(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ct-trav" className="block text-sm font-medium text-ink">Travellers</label>
                    <input id="ct-trav" type="number" min={1} max={100} value={travellers} onChange={(e) => setTravellers(Number(e.target.value))} className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-canvas border border-line rounded-md min-h-[44px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ct-budget" className="block text-sm font-medium text-ink">Total budget (PKR)</label>
                    <input id="ct-budget" type="number" min={0} step={5000} value={budgetPkr} onChange={(e) => setBudgetPkr(Number(e.target.value))} className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-canvas border border-line rounded-md min-h-[44px]" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="ct-date" className="block text-sm font-medium text-ink">Target departure date</label>
                  <input id="ct-date" type="date" value={travelDate} onChange={(e) => setTravelDate(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md min-h-[44px]" />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="ct-msg" className="block text-sm font-medium text-ink">Trip preferences</label>
                  <textarea id="ct-msg" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Hotel category, private jeep requirements, kids or senior-friendly pace..." className="w-full px-3.5 py-2.5 text-sm bg-canvas border border-line rounded-md" />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-3 text-sm font-medium text-white bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-md cursor-pointer min-h-[44px]"
                >
                  {submitting ? 'Sending...' : 'Request Custom Quote'}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* FAQ Section */}
        <div id="faq" className="pt-12 border-t border-line space-y-6">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink">Frequently Asked Questions</h2>
          <div className="divide-y divide-line border-y border-line">
            {FAQS.map((item, idx) => (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full py-4 text-left flex items-center justify-between gap-4 font-medium text-ink cursor-pointer"
                >
                  <span>{item.q}</span>
                  <span className="font-mono text-ink-muted shrink-0">{openFaq === idx ? '−' : '+'}</span>
                </button>
                {openFaq === idx && (
                  <p className="pb-4 text-sm text-ink-secondary leading-relaxed max-w-[70ch]">{item.a}</p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Compact Policy Summary */}
        <div id="policies" className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-6 text-sm text-ink-secondary">
          <div className="space-y-2">
            <h3 className="text-base font-semibold text-ink">Terms &amp; Cancellation Policy</h3>
            <p className="leading-relaxed">
              Bookings are confirmed only after payment verification by our team or payment gateway webhook. Seat reservations left unpaid beyond the hold window may be released automatically.
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="text-base font-semibold text-ink">Privacy &amp; Data Protection</h3>
            <p className="leading-relaxed">
              Contact and traveller details are used strictly to coordinate transport, hotel check-ins, and trip reminders. Payment card numbers and CVVs are never stored on our servers.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
