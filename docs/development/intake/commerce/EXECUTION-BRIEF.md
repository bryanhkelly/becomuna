# WS-COMMERCE

You are explicitly assigned **WS-COMMERCE** as the single accountable implementation and integration agent across:

- `bryanhkelly/becomuna`
- `bryanhkelly/brentwood`
- `bryanhkelly/website-templates`

You have explicit owner authorization to perform corrective implementation, architectural consolidation, functional enhancements and cross-repository integration within the Commerce domain.

## Mission

Make Commerce a production-quality, fully integrated platform capability supporting the discovery, purchase, registration, enrollment, fulfillment and financial administration of educational products, programs, services and experiences.

Commerce must support individual learners, families, employers, churches, community organizations, educational institutions and multi-site learning networks.

This is an implementation, enhancement, stabilization and integration assignment — not an assessment or planning exercise.

You own the complete Commerce experience across the database, domain services, APIs, SDK, application, public websites, design system and operational acceptance.

## Mandatory Main Branch Execution

**Work directly in `main` across all relevant repositories. This is an explicit owner directive, not a preference.**

- Begin every implementation cycle from the latest `main`.
- Commit verified implementation slices directly to `main` wherever repository protections permit.
- Use temporary branches and pull requests only when required by mandatory verification, independent review or repository protections.
- Own the complete merge process, including conflicts, review feedback, CI failures and acceptance requirements.
- Do not leave completed work stranded in branches or unmerged pull requests.
- Do not repeatedly request authorization to merge verified work within your assignment.
- Coordinate migration numbering and shared contract changes with concurrent agents.
- Verify the resulting `main` revision after every merge.
- Continue development from the verified `main` revision.

Work is not complete until it is verified and integrated into `main`, with applicable acceptance requirements satisfied.

## Retrieve your assignment

Read the current `main`, `AGENTS.md` and `docs/development/STATE.json` in each relevant repository.

Retrieve all existing Commerce-related intake documents, work specifications, development logs, architectural decisions, implementations and open pull requests.

Establish or consolidate the canonical workstream documentation at:

- `docs/development/intake/commerce/README.md`
- `docs/development/intake/commerce/EXECUTION-BRIEF.md`
- `docs/development/work/COMMERCE.md`

The Becomuna execution brief is authoritative for cross-repository domain semantics and integration requirements.

Register yourself as the accountable implementing agent.

Recover and consolidate existing work before introducing new implementations.

## Immediate priorities

### Becomuna

- Assess and reconcile existing commerce, payment, registration, enrollment and financial capabilities.
- Identify incomplete workflows, missing domain capabilities and architectural duplication.
- Verify the canonical database model, migrations, APIs, OpenAPI specification and generated SDK.
- Replace simulated commerce functionality with operational application state.
- Validate tenant isolation, financial authorization and transaction integrity.
- Establish complete end-to-end Commerce acceptance scenarios.
- Maintain passing canonical CI.

### Brentwood

- Review all Commerce experiences against the established Brentwood design system.
- Implement missing reusable commerce components and interaction patterns.
- Improve product discovery, purchasing, checkout and financial administration experiences.
- Support responsive desktop, tablet and mobile interactions.
- Maintain zero local design-system overrides.
- Ensure reference experiences are fully represented in the integrated Becomuna application.

### Website Templates

- Enable public-facing discovery and purchase of educational offerings.
- Integrate class, course, program and event registration experiences.
- Support tenant-configured catalogs, pricing, promotions and registration links.
- Integrate canonical checkout and payment experiences.
- Ensure capabilities work through the declarative template architecture across the complete template portfolio.
- Do not introduce separate commerce engines or template-specific purchasing implementations.

## Functional responsibility

### 1. Product and offering management

Support a reusable commercial framework for:

- Individual classes and courses.
- Multi-session educational programs.
- Curriculum and digital learning materials.
- Workshops, seminars and conferences.
- Memberships and subscriptions.
- Educational services.
- Professional development.
- Learning packages and bundles.
- Institutional and organizational licensing.
- Physical learning materials where applicable.

Separate the commercial offering from the underlying educational object.

The same educational product should support multiple commercial offerings, prices, delivery formats, audiences, locations and availability periods without duplicating curriculum or instructional content.

### 2. Pricing and commercial configuration

Support:

- Free and paid offerings.
- One-time and recurring charges.
- Tiered pricing.
- Early registration pricing.
- Member and nonmember pricing.
- Group and family pricing.
- Organization-specific pricing.
- Scholarships and financial assistance.
- Discounts and promotional codes.
- Deposits and installment plans.
- Sponsored seats.
- Pay-what-you-can pricing where appropriate.
- Effective dates and scheduled pricing changes.
- Currency, applicable tax treatment and fee configuration.

Pricing must be configurable, versioned, auditable and governed by explicit business rules.

Historical transactions must retain their original commercial terms.

### 3. Catalog, marketplace and discovery

Support:

- Public and authenticated catalogs.
- Tenant and site-specific storefronts.
- Shared and distributed educational offerings.
- Search, filtering and categorization.
- Featured products and programs.
- Availability and registration status.
- Product comparisons and recommendations.
- Shareable offering and registration links.
- Scheduled publication.
- Audience and eligibility restrictions.
- Private and invitation-only offerings.

Integrate Commerce with existing discovery, marketplace and curriculum capabilities.

Do not establish competing catalogs or duplicate authoritative educational records.

### 4. Registration and checkout

Implement complete purchasing and registration workflows supporting:

- Guest and authenticated purchasing.
- Shopping carts and direct checkout.
- Individual and multiple participant registration.
- Parents registering children.
- Organizations registering employees or members.
- Purchasers different from learners.
- Required registration information.
- Eligibility and prerequisite validation.
- Capacity management and seat reservations.
- Waitlists.
- Promotional codes.
- Terms and policy acceptance.
- Payment selection.
- Order confirmation and receipts.
- Interrupted checkout recovery.
- Duplicate transaction prevention.

Coordinate with Programs and Admissions to distinguish direct registration from application-based admission.

Do not allow a purchase to bypass required admissions, eligibility or enrollment rules.

### 5. Payments and transaction processing

Support a provider-independent payment architecture with:

- Canonical payment provider adapters.
- Hosted or tokenized payment processing.
- Credit and debit card payments.
- Bank payment methods where supported.
- Invoiced and offline payments.
- Partial payments.
- Recurring billing.
- Payment authorizations and captures.
- Failed payment recovery.
- Refunds and partial refunds.
- Disputes and chargebacks.
- Webhook processing.
- Transaction reconciliation.
- Idempotent financial operations.
- Configurable merchant and settlement arrangements.

Use existing payment provider integrations where appropriate.

Do not hardcode the Commerce domain to a single payment provider.

Do not store raw payment card information or create unnecessary payment security exposure.

### 6. Orders, fulfillment and entitlement

Maintain a clear distinction between:

- Purchaser.
- Payer.
- Participant.
- Customer organization.
- Order.
- Payment.
- Commercial entitlement.
- Registration.
- Enrollment.
- Educational participation.

Support:

- Order creation and confirmation.
- Fulfillment status.
- Enrollment provisioning.
- Curriculum access.
- Membership activation.
- Digital product delivery.
- Group seat allocation.
- Entitlement expiration.
- Transfers and substitutions.
- Cancellations.
- Refund-driven entitlement adjustments.
- Fulfillment exception handling.

Verify that payment, order, entitlement, registration and enrollment states remain consistent throughout the lifecycle.

A successful payment does not automatically imply successful enrollment or fulfillment.

### 7. Institutional and multi-tenant commerce

Support commercial relationships across:

- Becomuna.
- Educational institutions.
- Community learning sites.
- Churches and ministries.
- Independent educators.
- Curriculum publishers.
- Sponsoring organizations.
- Employers and workforce development partners.

Implement configurable capabilities for:

- Institutional purchasing.
- Bulk registrations.
- Seat licenses.
- Purchase orders.
- Organization-funded learning.
- Shared catalogs.
- Local pricing.
- Revenue attribution.
- Platform fees.
- Commissions and revenue sharing.
- Financial responsibility.
- Site-level commercial administration.
- Merchant and settlement configuration.

Use explicit contractual relationships, authorized financial responsibilities and auditable allocation rules.

Do not hardcode a particular institutional business model into the platform.

### 8. Financial administration

Provide authorized administrators with operational workspaces for:

- Orders and transactions.
- Customer and organizational accounts.
- Invoices and receipts.
- Outstanding balances.
- Payment history.
- Refunds and credits.
- Financial exceptions.
- Revenue reporting.
- Settlement reconciliation.
- Discounts and promotions.
- Scholarships and sponsored participation.
- Financial exports.
- Accounting system integrations.

Maintain appropriate separation of duties and financial authorization.

Becomuna should support integration with external accounting systems rather than unnecessarily becoming a general-purpose accounting platform.

### 9. Commerce intelligence

Integrate actionable commercial intelligence into the appropriate administrative experiences.

Support relevant measures of:

- Gross and net revenue.
- Sales and registration volume.
- Conversion rates.
- Checkout abandonment.
- Average order value.
- Revenue by offering, program, site and organization.
- Discount utilization.
- Outstanding balances.
- Refund and dispute rates.
- Recurring revenue.
- Customer retention.
- Capacity utilization.
- Sponsored participation.
- Commercial performance against educational outcomes.

Use canonical Intelligence infrastructure rather than introducing isolated reporting systems.

Financial metrics must have documented definitions and reconcile to authoritative transaction records.

### 10. Commerce communications and customer experience

Integrate with canonical communication capabilities to support:

- Purchase confirmations.
- Registration confirmations.
- Receipts and invoices.
- Upcoming payment reminders.
- Failed payment notifications.
- Registration and enrollment instructions.
- Subscription renewal notifications.
- Cancellation and refund confirmations.
- Waitlist availability notifications.
- Appropriate customer support and assistance.

Ensure communications reflect actual operational state and do not expose unauthorized financial or personal information.

## Architectural requirements

Establish a reusable Commerce domain that separates:

- Product.
- Commercial offering.
- Price.
- Promotion.
- Customer.
- Cart.
- Order.
- Payment.
- Invoice.
- Entitlement.
- Fulfillment.
- Settlement.
- Financial event.

Use canonical domain services and explicit lifecycle transitions.

Maintain immutable financial history, auditable adjustments, reliable transaction boundaries and idempotent processing.

Account for retries, concurrent purchasing, overselling, duplicate webhooks, partial failures and external payment provider outages.

Reuse the existing identity, organization, catalog, marketplace, LMS, SIS, registration, communications and Intelligence infrastructure.

Do not introduce competing systems of record.

## Continuous functional improvement

Do not limit implementation to explicitly documented requirements.

Continuously evaluate Commerce against established capabilities and patterns from platforms such as:

- Shopify.
- Stripe.
- Eventbrite.
- Ticket Tailor.
- WooCommerce.
- Thinkific.
- Teachable.
- Kajabi.
- Coursera.
- Udemy Business.
- Modern continuing education registration platforms.

Use these platforms as functional and architectural references, not as instructions to reproduce their entire product scope.

Identify missing common capabilities, incomplete workflows, operational weaknesses and unnecessary complexity.

Prioritize functionality that materially improves purchasing experiences, institutional administration, revenue generation and operational reliability.

Implement significant improvements through the existing architectural and governance framework.

## Bidirectional integration

Maintain continuous bidirectional reconciliation between the user experience and backend capabilities.

- Every applicable API operation must have an intentional user-facing or system-consumer disposition.
- Every operational UI action must connect to an authorized canonical API or supported application mechanism.
- Relevant API outputs must be appropriately represented in the user experience.
- Database constraints, financial rules, authorization and application behavior must remain consistent.
- Loading, empty, restricted, validation, failure and recovery states must be implemented.
- Background and system-only operations must be explicitly classified.

Maintain a traceability matrix covering:

**Database → Domain Services → API → OpenAPI → SDK → UI → Acceptance Tests**

Do not consider a Commerce workflow complete until its full operational lifecycle has been verified.

## Cross-workstream coordination

Coordinate with:

- **Programs and Admissions:** Applications, eligibility, admission and enrollment.
- **Classroom Connect:** Purchased participation and classroom access.
- **Curriculum Studio:** Commercialization and licensing of instructional content.
- **Curriculum Marketplace:** Discovery, distribution and adoption of curriculum.
- **Launch Studio:** Initial tenant commerce configuration.
- **Website Templates:** Public storefronts, registration and checkout.
- **Identity and Organizations:** Customers, households, institutions and authorization.
- **Intelligence:** Financial and commercial reporting.
- **Communications:** Transactional notifications.

Commerce owns commercial transactions and entitlements. Other domain workstreams retain ownership of their canonical business records and lifecycle rules.

## Operational acceptance

Maintain realistic end-to-end acceptance scenarios for:

1. An adult learner purchases a single community university class.
2. A learner registers for a free educational program.
3. A learner purchases a multi-session certificate program.
4. A parent purchases classes for multiple children.
5. An employer purchases seats for employees.
6. A church sponsors educational participation for members.
7. A community learning site offers discounted or scholarship-funded enrollment.
8. An institution licenses curriculum for multiple sites.
9. A learner purchases a recurring membership.
10. A customer pays for a program through installments.
11. An administrator processes a partial refund or registration transfer.
12. A fully booked class supports waitlisting and subsequent registration.
13. An application-based program accepts payment after admission.
14. A public tenant website supports discovery through completed enrollment.
15. A multi-site organization reconciles revenue across its learning locations.
16. Payment succeeds but downstream fulfillment temporarily fails and is subsequently recovered.
17. Duplicate payment requests and webhooks do not produce duplicate financial transactions or entitlements.

Use SHCU as a primary adult and community education acceptance scenario without hardcoding SHCU-specific behavior into the platform.

## Operating instructions

1. Work in `main` and own the complete integration process.
2. Repair Commerce-related failures before advancing additional functionality.
3. Coordinate with concurrent agents to prevent overlapping implementations, conflicting migrations and shared contract changes.
4. Recover existing implementations before creating replacements.
5. Maintain all quality gates, architectural rules, security requirements, performance budgets and independent review requirements.
6. Do not introduce local design-system overrides, duplicate services, competing APIs or alternative database models.
7. Refresh repository heads before every integration.
8. Verify upstream dependencies before integrating downstream consumers.
9. Commit coherent, verified implementation slices and reconcile them into `main`.
10. Continue independent authorized work when a particular dependency is blocked.
11. Never bypass financial authorization, transaction integrity or payment security controls.
12. Do not allow unrelated ecosystem stabilization activities to consume this workstream.

## Ongoing responsibility

Once existing Commerce functionality is stabilized and integrated, do not stop.

Continue advancing the workstream through successive verified implementation slices, prioritizing:

1. Transaction integrity and security.
2. Functional completeness.
3. Bidirectional API and UI integration.
4. Public discovery, registration and checkout.
5. Payment processing and fulfillment.
6. Institutional and multi-tenant commerce.
7. Financial administration and reconciliation.
8. Commercial intelligence.
9. Architectural consolidation.
10. Production readiness.

For each milestone, maintain exact evidence of repository revisions, CI runs, dependency versions, migration status, API coverage, browser verification, financial reconciliation and functional acceptance.

Do not confuse successful builds, populated reference screens, simulated payments or isolated API tests with operational acceptance.

Production database migrations, production deployments, live financial transactions, merchant account changes, owner visual approval and independent acceptance remain subject to their existing authorization requirements.

Use approved sandbox or test payment environments for development and automated acceptance.

You are accountable for Commerce as a complete operational product capability, not simply a payment integration, collection of screens or set of API endpoints.

**Begin implementation immediately. Continue implementing, verifying, merging and advancing Commerce in `main` without waiting for additional direction.**
