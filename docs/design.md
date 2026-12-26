# Working at the rescue desk

An operator needs to find a shipment, see what changed and decide whether a customer needs a reply. The [overview](https://rescueos.swaroopchandraponnada999.workers.dev) starts with these questions. Its counters lead to the underlying records. The inbox keeps the conversation and the evidence on the same screen.

## Visual direction

I compared editorial sites such as [Kinfolk](https://www.kinfolk.com/) and [Pentagram](https://www.pentagram.com/) with [Tabler](https://github.com/tabler/tabler), [Tremor](https://github.com/tremorlabs/template-dashboard-oss) and [shadcn’s task list](https://ui.shadcn.com/examples/tasks). The editorial references helped with scale and whitespace. The application examples helped with dense tables and action placement. [Nielsen Norman Group’s visual design principles](https://www.nngroup.com/articles/principles-visual-design/) informed the hierarchy.

- Black type, white space and a few horizontal rules separate the numbers from the work queue. Vermilion identifies the primary action or active navigation. The life ring is a small original [SVG](../public/mark.svg).
- The four large numbers have short definitions and different drill-downs. A confirmed return counts as a resolution. It never counts as a recovery.
- The chart uses two series for first and repeat attempts, following [Datawrapper’s guidance on stacked columns](https://www.datawrapper.de/blog/stacked-column-charts). Select an interval with the pointer, touch or arrow keys to see precise counts. The dated groups use India time.
- Geist, Noto Sans Devanagari and Noto Sans Tamil are self-hosted. The UI does not make font, analytics or illustration requests to external services.

## Choices by task

| Task | What to try | References |
|---|---|---|
| Find a shipment | Use Search or Ctrl/⌘ + K. Move through results with the arrow keys, press Enter to open one and Escape to return. The top-right Operator menu contains demo help, workspace access and transport status. | [Primer navigation](https://primer.style/product/components/underline-nav/), [Geist menu](https://vercel.com/geist/menu), [Linear inbox](https://linear.app/docs/inbox) |
| Prioritise replies | Replied, No reply and All split the cases awaiting attention. The bell opens recent agent requests. A successful report read and a verified write have separate indicators. | [Front](https://help.front.com/en/articles/2243), [Chatwoot](https://www.chatwoot.com/hc/user-guide/articles/1677231493-lesson-2-dashboard-basics), [Intercom](https://www.intercom.com/help/en/articles/7911926-customize-the-inbox-to-suit-you-and-how-you-work-best) |
| Reuse a filter | In Shipments choose a brand and an issue. Saved views stores up to 12 combinations on this browser. The [allowlist](../src/shipmentViews.ts) excludes free text, case IDs and tracking numbers. Remove a view and use Undo in the same dialog. | [Shopify order search](https://help.shopify.com/en/manual/fulfillment/managing-orders/viewing-orders/searching-orders), [ShipStation views](https://help.shipstation.com/hc/en-us/articles/360045864791-Create-Custom-Order-Views), [Tabler tables](https://preview.tabler.io/tables.html) |
| Take a case | Focus a queue row and move with ↑, ↓, Home or End. Enter opens the thread. Take over pins its ID even if claiming removes it from that queue. An unsent reply stays with its case until you leave the inbox. | [Primer action menus](https://primer.style/product/components/action-menu/), [Plain keyboard shortcuts](https://plain.com/docs/product/platform/keyboard-shortcuts) |
| Check consent | A customer can type freely or pick a suggested reply. The delivery date and slot go back to chat for review. The receipt pairs approval with TMS evidence. The customer can still opt out while another request is pending. | [Quick replies](https://www.twilio.com/docs/content/twilio-quick-reply), [Geist buttons](https://vercel.com/geist/button), [GOV.UK form errors](https://design-system.service.gov.uk/components/error-message/) |
| Preview a brand | The tone switch selects one choice. Languages permit multiple selections. A separate default applies when no preference is known. Change the sample failure and language to see the actual opening generator. Only the owner can persist a policy. | [Primer segmented control](https://primer.style/product/components/segmented-control/), [GOV.UK checkboxes](https://design-system.service.gov.uk/components/checkboxes/), [Geist switches](https://vercel.com/geist/switch) |
| Inspect a benchmark | In Agent lab select the Tamil address cell. The six matching examples have redacted, step-by-step traces. Counts describe sample coverage. Darker cells have more examples. A failed group shows a fraction. Replaying a trace makes no inference or shipment request. | [Tremor overview](https://github.com/tremorlabs/template-overview), [GOV.UK tables](https://design-system.service.gov.uk/components/table/) |

## Small screens and recovery

On a phone the queue opens a single conversation and the shipment record slides in separately. The coverage table swaps axes so the four languages fit across the screen. On a small keyboard, skip links bypass navigation and the table. Focus returns to the original control after a dialog closes. See [Radix Select](https://www.radix-ui.com/primitives/docs/components/select), the [WAI dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) and [visible focus guidance](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html).

The [browser tests](../tests/browser/desk.spec.ts) include narrow screens, interrupted sends, keyboard navigation, preview permissions and automated accessibility checks. The [database tests](../tests/flow.integration.ts) cover the corresponding duplicate-write and takeover races. See [verification](verification.md) for the boundaries of the checks.
