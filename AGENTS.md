# VelaVaani — Permanent Product, Architecture, Design & Engineering Rules

Read and follow these instructions for every future task in this workspace.

## PRODUCT

**VelaVaani** is a multilingual, voice-first AI startup and small-business operating system.
**Tagline:** *"One AI. Every Business. Every Voice."*

It supports two user journeys:
1. **START**: Help people discover business ideas, evaluate feasibility, plan budgets, understand applicable registrations, and launch businesses.
2. **MANAGE**: Help existing businesses manage money, sales, inventory, orders, customers, suppliers, employees, partners, and growth.

## MANDATORY LANGUAGES

- **Tamil** (`ta-IN`)
- **English** (`en-IN`)
- **Hindi** (`hi-IN`)

## DESIGN PRIORITY

- Professional, premium, exceptionally usable mobile-first interface. Laptop must also have an excellent desktop experience.
- **Visual personality**: trustworthy, intelligent, welcoming, modern Indian SaaS product.
- **Main palette**: white, aqua, teal, and deep navy.
- Use consistent typography, spacing, borders, radii, cards, icons, shadows, and responsive layouts.
- Never make the product look like a generic AI-generated dashboard or a basic student project.

## UX RULES

- Design mobile screens first.
- Support `360px` mobile width without horizontal overflow.
- Use minimum `44px` touch targets.
- Keep the primary microphone action easily accessible.
- Use clear navigation, short labels, large readable text, and friendly explanations.
- Provide polished loading, empty, error, success, and confirmation states.
- Use accessible contrast and keyboard navigation.
- Use Lucide icons consistently; avoid random emojis as interface icons.
- Use realistic content and label all demonstration data.
- Do not create decorative controls that do nothing.

## ENGINEERING RULES

- Use React, TypeScript, Vite, and Tailwind CSS.
- Use modular, reusable components.
- Use strict TypeScript. Avoid `any` where possible.
- Separate frontend, business logic, API integrations, and database access.
- Use Zod or equivalent schema validation for critical inputs.
- Use deterministic backend logic for money calculations.
- Never let an LLM directly write financial database records.
- Never expose Gemini API keys or server credentials in frontend code.
- Apply authentication, business-level data isolation, and role-based access.
- Record sensitive changes in an audit log.
- Keep an `.env.example` file and never commit real secrets.
- Build a working demo mode with clearly identified sample data when integrations are not configured.
- Never pretend that an unconfigured API or database integration is working.

## DEVELOPMENT RULES

- Inspect existing code before changing anything.
- Preserve working functionality.
- Never replace the entire project unnecessarily.
- Plan large changes before implementing them.
- Build one coherent feature at a time.
- Run the relevant tests and build after changes.
- Use the browser to inspect the actual UI at mobile and desktop sizes.
- Fix visual and functional problems before declaring a task complete.
- Document setup, environment variables, and deployment.
- Do not build the entire product in one step. Implement only the feature explicitly requested in each development task.
