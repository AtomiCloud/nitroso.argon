<script lang="ts">
    import {Button} from "$lib/components/ui/button";
    import BottomSheet from "$lib/components/core/BottomSheet.svelte";
    import AmountKeypad from "../Wallets/keypad/AmountKeypad.svelte";
    import {formatSgd, textToCents} from "../Wallets/keypad/amount";
    import {WITHDRAW_CHIPS} from "./pieces/sheet";
    import {toCents} from "./pieces/validation";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import InfoTip from "$lib/components/core/InfoTip.svelte";
    import {type SafeParseError, type ZodIssue} from "zod";
    import {toResult} from "$lib/utility";
    import {calcFee, describeFee, isZeroFee, loadFee, roundToEvenCents} from "$lib/api/fee";
    import {api} from "../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {FeeRes, RefundablePoolRes, WalletPrincipalRes, WithdrawalSettingsRes} from "$lib/api/core/data-contracts";
    import {AlertTriangle, CreditCard, Landmark, LucideLoader} from "lucide-svelte";
    import {tick} from "svelte";
    import Validation from "$lib/components/core/Validation.svelte";
    import {Input} from "$lib/components/ui/input";
    import {_} from "svelte-i18n";
    import {lang, formatMoney} from "$lib/i18n";
    import {
        DEFAULT_WITHDRAWAL_SETTINGS,
        makeCreateWithdrawalSchema,
        amountAboveCeiling,
        methodAvailability,
        methodSubmittable,
        payNowCeiling,
        reconcileMethod,
        classifyCreateWithdrawalFailure,
        isCreatedWithdrawal,
        toCreateWithdrawalReq,
        normalizePayeeName,
        type WithdrawalMethod,
    } from "./withdrawal";
    import {isPayeeNameInvalid, isPayeeNameRequired} from "./payout";
    import {describeProblem} from "./pieces/problem";
    import {resolveMinimum} from "./minimum";

    export let userId: string;

    export let wallet: WalletPrincipalRes;

    /** the sheet is open; bindable so the wallet header can open it */
    export let open = false;
    /** show the "Make a Withdrawal" button (the withdrawals page); the wallet home opens the sheet itself */
    export let showTrigger = true;

    // states
    let dialogOpen = false;
    $: dialogOpen = open;
    let submitting = false;
    let errors: ZodIssue[] = [];
    let taints: Record<string, boolean> = {}

    // CardRefund is the default method; the actual selectability of each
    // method is server policy (withdrawal settings) — see `availability`.
    let method: WithdrawalMethod = "CardRefund";

    // withdrawal fee (flat SGD + percentage, e.g. 4 = 4%). Loaded lazily when
    // the dialog opens; on failure the fee breakdown is simply hidden. The same
    // fee applies to both methods (zinc charges it on the rail-agnostic gross).
    let feeInfo: FeeRes | null = null;
    let feeRequested = false;

    // card-refundable pool: how much of the wallet can go back onto the user's
    // cards right now, and the payment window it was computed over. null while
    // loading; poolFailed on fetch error (the card option then explains itself
    // and submission is blocked — the server re-checks anyway).
    let refundable: RefundablePoolRes | null = null;
    let poolRequested = false;
    let poolFailed = false;

    // withdrawal-method policy (zinc withdrawal settings): which rails are on
    // and how PayNow behaves. null while loading; on fetch failure we fall
    // back to zinc's defaults — the server re-enforces the real policy on
    // create, so the fallback only ever costs a clean server rejection.
    let settings: WithdrawalSettingsRes | null = null;
    let settingsRequested = false;

    // fee + pool + settings load in parallel, each triggered independently by
    // dialog open (three reactive one-shots = three concurrent requests)
    $: if (dialogOpen && !feeRequested) {
        feeRequested = true;
        loadFeeInfo();
    }

    $: if (dialogOpen && !poolRequested) {
        poolRequested = true;
        loadRefundable();
    }

    $: if (dialogOpen && !settingsRequested) {
        settingsRequested = true;
        loadSettings();
    }

    async function loadFeeInfo() {
        feeInfo = await loadFee($api, "Withdrawal", $_('withdrawals.create.feeLoadFailed', { locale: $lang }));
    }

    async function loadSettings() {
        await toResult(() => $api.vWithdrawalSettingsCurrentDetail("1.0"),
            $_('withdrawals.create.settingsLoadFailed', { locale: $lang }))
            .match({
                ok: (s) => {
                    settings = s;
                },
                err: (e) => {
                    console.error(e);
                    settings = DEFAULT_WITHDRAWAL_SETTINGS;
                }
            });
    }

    async function loadRefundable() {
        await toResult(() => $api.vWithdrawalRefundableDetail(userId, "1.0"),
            $_('withdrawals.create.poolLoadFailed', { locale: $lang }))
            .match({
                ok: (p) => {
                    refundable = p;
                    poolFailed = false;
                },
                err: (e) => {
                    console.error(e);
                    poolFailed = true;
                }
            });
    }

    type Withdrawal = { amount: number; payNowNumber?: string; payeeName?: string };

    const val: Withdrawal = {
        amount: 0,
        payNowNumber: "",
        payeeName: "",
    }

    // zinc's own verdict on the PayNow legal name (payee_name_required /
    // payee_name_invalid on a 4xx create), shown at the field until the user
    // edits the name or submits again
    let serverPayeeError: 'required' | 'invalid' | null = null;

    function onPayeeInput() {
        serverPayeeError = null;
        return onChange("payeeName")();
    }

    const onChange = (path: string) => async () => {
        await tick();
        taints[path] = true;
        validate();
    }

    function validate() {
        const r = createWithdrawalSchema.safeParse(val);
        if (!r.success) {
            const e = r as SafeParseError<Withdrawal>;
            errors = e.error.errors;
        } else {
            errors = [];
        }
    }

    function revalidateOnSchema(_schema: ReturnType<typeof makeCreateWithdrawalSchema>) {
        if (Object.keys(taints).length === 0) return;
        validate();
    }

    function selectMethod(m: WithdrawalMethod) {
        if (m === "CardRefund" && availability.card !== "selectable") return;
        if (m === "PayNow" && availability.payNow !== "selectable") return;
        method = m;
    }

    async function submit() {
        onChange("");
        if (errors.length === 0 && methodAvailable) {
            const v = createWithdrawalSchema.parse(val);
            await makeWithdrawal(v);
        }
    }

    // a failed create must never throw out of the click handler, and the
    // button always comes back (finally). A clear zinc rejection says "nothing
    // was withdrawn" and keeps the dialog open with the form as typed; any
    // other failure may have created the withdrawal (see
    // classifyCreateWithdrawalFailure), so the dialog closes onto the
    // refreshed list instead of offering a quick (possibly duplicate) retry.
    async function makeWithdrawal(v: Withdrawal) {
        submitting = true;
        serverPayeeError = null;
        try {
            await toResult(() => $api.vWithdrawalCreate(
                userId, "1.0", toCreateWithdrawalReq(method, v)), $_('withdrawals.create.failed', { locale: $lang }))
                .match({
                    ok: (created) => {
                        // 2xx without the withdrawal in the body: can't confirm it
                        if (!isCreatedWithdrawal(created)) return unconfirmed();
                        toast.info($_('withdrawals.create.success', { locale: $lang, values: { amount: formatMoney(v.amount, $lang) } }));
                        open = false;
                        refresh();
                    },
                    err: (e) => {
                        console.error(e);
                        const failure = classifyCreateWithdrawalFailure(e);
                        if (failure.kind === "rejected") {
                            // a payee-name rejection is also pinned to the name
                            // field (PayNow only) so the user sees what to fix
                            // — but only while the field still holds the name that was
                            // sent: an edit made while the request was in flight is a
                            // new name zinc has not judged yet
                            if (method === "PayNow" && (isPayeeNameRequired(e) || isPayeeNameInvalid(e))
                                && normalizePayeeName(val.payeeName) === v.payeeName) {
                                serverPayeeError = isPayeeNameRequired(e) ? 'required' : 'invalid';
                            }
                            toast.error($_('withdrawals.create.rejected', { locale: $lang, values: { reason: describeProblem(e, (k, v) => $_(k, { locale: $lang, values: v }), failure.reason) } }));
                        } else {
                            unconfirmed();
                        }
                    }
                });
        } catch (e) {
            console.error(e);
            unconfirmed();
        } finally {
            submitting = false;
        }
    }

    // the outcome is unknown: never claim nothing moved. Close the dialog so
    // the user lands on the withdrawals list, refreshed so a withdrawal that
    // did go through shows up there (create has no idempotency key, so Request
    // must not stay one click away). The typed values stay in the form.
    function unconfirmed() {
        toast.error($_('withdrawals.create.unconfirmed', { locale: $lang }));
        open = false;
        refresh();
    }

    // reload page data after a create; a failing reload must not surface as an
    // unhandled rejection from the dialog
    function refresh() {
        // the refundable pool and the PayNow room just changed: read them again the next time the sheet opens
        // (kept in place meanwhile, so nothing flips while the sheet is closed)
        poolRequested = false;
        // wrapped so a synchronous throw is caught too, not just a rejection
        Promise.resolve().then(() => invalidateAll()).catch((e) => console.error(e));
    }

    $: amountNum = Number(val.amount);

    // policy → per-option availability, recomputed on every amount keystroke
    // so the FallbackOnly PayNow unlock (pool < amount) is live. While the
    // settings are loading, zinc's defaults keep the layout stable (card on,
    // PayNow fallback-locked).
    $: availability = methodAvailability(settings ?? DEFAULT_WITHDRAWAL_SETTINGS,
        refundable?.pool ?? null, amountNum, refundable);

    // zinc #145: under FallbackOnly a classic PayNow may take only the money the cards cannot take (plus money a card
    // refused). `payNowCeiling` is that exact amount, or null on an older zinc (the old rule then stays untouched).
    $: ceiling = payNowCeiling(settings ?? DEFAULT_WITHDRAWAL_SETTINGS, refundable);
    // the typed amount is above it: PayNow stays locked, and the form says why and offers the amount that fits
    $: overRoom = amountAboveCeiling(ceiling, amountNum);

    // reconcile the selection with the (re)computed availability (see
    // reconcileMethod): flip PayNow back to card when the fallback re-locks,
    // and move card → PayNow when card can't be used but PayNow can (policy
    // off, or nothing refundable to a card — PayNow is then the default).
    //
    // ORDER MATTERS. Svelte 4 runs `$:` statements once per tick, sorted by
    // the assignments it can SEE — it cannot see an assignment hidden inside a
    // called function. So this must stay a visible `method = …` assignment
    // (re-runs only when `availability` changes; `method` itself is not a
    // dependency of its own assignment), and the schema + revalidation below
    // must stay after it. Otherwise the schema is built for the old method in
    // the same tick the method flips and never rebuilt (pool 0 → PayNow shown
    // selected but validated with the card schema → Request stuck disabled).
    // CreateWithdrawal.test.ts mounts the component to pin this.
    $: method = reconcileSelection(availability);

    function reconcileSelection(a: ReturnType<typeof methodAvailability>): WithdrawalMethod {
        const r = reconcileMethod(method, a);
        if (r.announceBackToCard) {
            toast.info($_(ceiling != null ? 'withdrawals.create.backToCardRoom' : 'withdrawals.create.backToCard', { locale: $lang }));
        }
        return r.method;
    }

    // form validations — rebuilt per method / pool / locale so bounds and
    // messages always match the current state (must come after the method
    // reconcile above — see the note there)
    // zinc #115 sends the minimum with the settings; an older zinc (or a failed load) falls back to 1.00
    $: minimum = resolveMinimum(settings?.minWithdrawalAmount);
    $: createWithdrawalSchema = makeCreateWithdrawalSchema($lang, {
        usable: wallet.usable,
        method,
        pool: refundable?.pool ?? null,
        minimum,
    });

    // re-validate when the schema itself changes (method switch, pool arriving,
    // locale switch) so a stale bound never gates or un-gates the submit
    $: revalidateOnSchema(createWithdrawalSchema);

    // the card option additionally needs the refundable pool to be loaded and
    // positive; when it failed to load (or is 0 with PayNow hidden) the option
    // stays visible but explains why and the submit stays blocked
    $: methodAvailable = methodSubmittable(method, availability, refundable?.pool ?? null);

    $: isValid = errors.length === 0 && Object.entries(taints).length > 0;

    // the legal-name field is described by its hint plus whichever error is
    // showing (the client one only once the field is touched, like Validation)
    $: payeeClientError = taints.payeeName === true && errors.some(e => e.path.join(".") === "payeeName");
    $: payeeDescribedBy = [
        `withdraw-payee-hint-${userId}`,
        payeeClientError ? `withdraw-payee-error-${userId}` : null,
        serverPayeeError ? `withdraw-payee-server-error-${userId}` : null,
    ].filter(Boolean).join(" ");

    // live fee breakdown (display only — flat + percentage with banker's
    // rounding, capped at the amount, matching the server's authoritative
    // FeeCalculator cent-for-cent). Shared by both methods. A fee of exactly
    // 0% + $0 means the fee is disabled: net == gross, so the whole breakdown
    // (including the "you'll receive" line) is hidden; null means the fee
    // failed to load and the breakdown is hidden too.
    $: showFeeBreakdown = feeInfo != null && !isZeroFee(feeInfo) && Number.isFinite(amountNum) && amountNum > 0 && amountNum <= wallet.usable;
    $: feeAmount = feeInfo != null && Number.isFinite(amountNum) ? calcFee(feeInfo, amountNum) : 0;
    $: netAmount = roundToEvenCents(amountNum - feeAmount);
    $: feeDesc = feeInfo != null ? describeFee(feeInfo, $_, $lang) : "";

    // ---- wallet redesign B: keypad + sheet (display only; the form logic above is unchanged) ----
    // the keypad writes the typed text into the same `val.amount` the old input was bound to, through the
    // same onChange("amount") taint + zod path
    let amountText = "";
    let syncedAmount = "";
    $: if (amountText !== syncedAmount) {
        syncedAmount = amountText;
        val.amount = amountText as unknown as number;
        onChange("amount")();
    }
    // Max = everything this method can take right now (card: within the refundable pool; PayNow under the room rule: within the room)
    $: maxCents = method === "CardRefund" && refundable != null
        ? Math.min(toCents(wallet.usable), toCents(Math.max(0, refundable.pool)))
        : method === "PayNow" && ceiling != null
            ? Math.min(toCents(wallet.usable), toCents(ceiling))
            : toCents(wallet.usable);

    // "Withdraw S$X by PayNow": fill in the amount PayNow can take and pick PayNow. The assignment to `method` is
    // visible to Svelte, and the amount flows through the same keypad text → val.amount → availability chain, so
    // reconcile sees PayNow open in the same flush and leaves the choice alone.
    function useRoomAmount() {
        if (ceiling == null || ceiling <= 0) return;
        amountText = ceiling.toFixed(2);
        method = "PayNow";
    }
    $: chips = [
        ...WITHDRAW_CHIPS.map(d => ({label: formatSgd(d, $lang, {whole: true}), cents: d * 100, disabled: d * 100 > maxCents, testid: `withdraw-chip-${d}`})),
        {label: $_('withdrawals.sheet.max', {locale: $lang}), cents: maxCents, disabled: maxCents <= 0, testid: 'withdraw-all'},
    ];
    $: amountError = taints.amount === true ? errors.find(e => e.path.join(".") === "amount")?.message ?? null : null;
    $: typedCents = textToCents(amountText);
    // the one button states the exact action once the form is valid
    // Both methods name the amount typed (the gross leaving the wallet); the fee line under the keypad says what
    // arrives ("You receive S$Y after the 4% fee"). "Refund S$X to your card" only when no fee is taken (X lands on
    // the card); with a fee, or while the fee is unknown, the card label says "Withdraw S$X to your card".
    $: submitLabel = !(isValid && methodAvailable && typedCents != null && typedCents > 0)
        ? $_('withdrawals.sheet.title', {locale: $lang})
        : method === "PayNow"
            ? $_('withdrawals.sheet.confirmPayNow', {locale: $lang, values: {amount: formatSgd(typedCents / 100, $lang)}})
            : feeInfo != null && isZeroFee(feeInfo)
                ? $_('withdrawals.sheet.legacyConfirmCard', {locale: $lang, values: {amount: formatSgd(typedCents / 100, $lang)}})
                : $_('withdrawals.sheet.legacyWithdrawCard', {locale: $lang, values: {amount: formatSgd(typedCents / 100, $lang)}});
</script>

{#if showTrigger}
    <Button class="w-full max-w-80" aria-haspopup="dialog" aria-expanded={dialogOpen} on:click={() => (open = true)}>
        {$_('withdrawals.create.trigger', { locale: $lang })}
    </Button>
{/if}

<BottomSheet open={dialogOpen} title={$_('withdrawals.sheet.title', { locale: $lang })} testid="withdraw-sheet" on:close={() => (open = false)}>
    {#if availability.unavailable}
        <!-- no rail is open (card off + PayNow hidden): explain and block -->
        <Alert.Root>
            <AlertTriangle class="h-4 w-4"/>
            <Alert.Title>{$_('withdrawals.create.unavailableTitle', { locale: $lang })}</Alert.Title>
            <Alert.Description>{$_('withdrawals.create.unavailable', { locale: $lang })}</Alert.Description>
        </Alert.Root>
    {:else}
        <!-- method boxes, driven by server policy (same rules as before) -->
        <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label={$_('withdrawals.create.methodLabel', { locale: $lang })}>
            <button type="button" role="radio" aria-checked={method === "CardRefund"}
                    disabled={availability.card !== "selectable"}
                    class="flex min-h-14 flex-col items-start gap-1 rounded-2xl border-[1.5px] p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring
                           {method === 'CardRefund' ? 'border-primary ring-1 ring-primary' : 'border-border'}
                           {availability.card === 'selectable' ? 'hover:bg-muted/60' : 'cursor-not-allowed border-dashed bg-muted/40 opacity-70'}"
                    on:click={() => selectMethod("CardRefund")}>
                <span class="flex items-center gap-2 font-semibold text-foreground">
                    <CreditCard class="h-4 w-4 shrink-0" aria-hidden="true"/>
                    {$_('withdrawals.create.methodCardRefund', { locale: $lang })}
                </span>
                <span class="text-xs text-muted-foreground">
                    {#if availability.card === "selectable"}
                        {$_('withdrawals.create.methodCardRefundDesc', { locale: $lang })}
                    {:else if availability.card === "empty"}
                        {$_('withdrawals.create.methodCardRefundEmpty', { locale: $lang, values: { windowDays: refundable?.windowDays } })}
                    {:else}
                        {$_('withdrawals.create.methodCardRefundDisabled', { locale: $lang })}
                    {/if}
                </span>
            </button>
            {#if availability.payNow !== "hidden"}
                <button type="button" role="radio" aria-checked={method === "PayNow"}
                        disabled={availability.payNow !== "selectable"}
                        class="flex min-h-14 flex-col items-start gap-1 rounded-2xl border-[1.5px] p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring
                               {method === 'PayNow' ? 'border-primary ring-1 ring-primary' : 'border-border'}
                               {availability.payNow === 'selectable' ? 'hover:bg-muted/60' : 'cursor-not-allowed border-dashed bg-muted/40 opacity-70'}"
                        on:click={() => selectMethod("PayNow")}>
                    <span class="flex items-center gap-2 font-semibold text-foreground">
                        <Landmark class="h-4 w-4 shrink-0" aria-hidden="true"/>
                        {$_('withdrawals.create.methodPayNow', { locale: $lang })}
                    </span>
                    <span class="text-xs text-muted-foreground">
                        {#if availability.payNow === "selectable"}
                            {$_('withdrawals.create.methodPayNowDesc', { locale: $lang })}
                        {:else if ceiling != null}
                            {ceiling > 0
                                ? $_('withdrawals.create.methodPayNowRoom', { locale: $lang, values: { room: formatSgd(ceiling, $lang) } })
                                : $_('withdrawals.create.methodPayNowNoRoom', { locale: $lang })}
                        {:else}
                            {$_('withdrawals.create.methodPayNowFallback', { locale: $lang })}
                        {/if}
                    </span>
                </button>
            {/if}
        </div>
        <p class="text-xs text-muted-foreground">{$_('withdrawals.sheet.explainer', { locale: $lang })}</p>
        {#if overRoom && ceiling != null}
            <!-- zinc #145: PayNow takes only the money the cards cannot take; say so and offer the amount that fits -->
            <div class="flex flex-col items-start gap-2 rounded-2xl border border-border bg-muted/40 p-3 text-sm" data-testid="paynow-room-note" aria-live="polite">
                <p>
                    {ceiling > 0
                        ? $_('withdrawals.create.payNowRoomLimit', { locale: $lang, values: { room: formatSgd(ceiling, $lang) } })
                        : $_('withdrawals.create.payNowRoomNone', { locale: $lang })}
                </p>
                {#if ceiling > 0}
                    <Button type="button" variant="outline" class="h-10 rounded-xl" data-testid="paynow-room-use" disabled={submitting} on:click={useRoomAmount}>
                        {$_('withdrawals.create.payNowRoomUse', { locale: $lang, values: { room: formatSgd(ceiling, $lang) } })}
                    </Button>
                {/if}
            </div>
        {/if}
    {/if}

    {#if method === "CardRefund" && availability.card === "selectable"}
        <!-- refundable pool: how much can go back onto the cards -->
        {#if refundable == null && !poolFailed}
            <div class="flex items-center gap-2 text-sm text-muted-foreground">
                <LucideLoader class="h-4 w-4 animate-spin" aria-hidden="true"/>
                {$_('withdrawals.create.poolLoading', { locale: $lang })}
            </div>
        {:else if poolFailed}
            <Alert.Root>
                <AlertTriangle class="h-4 w-4"/>
                <Alert.Title>{$_('withdrawals.create.poolUnavailableTitle', { locale: $lang })}</Alert.Title>
                <Alert.Description>{$_('withdrawals.create.poolUnavailable', { locale: $lang })}</Alert.Description>
            </Alert.Root>
        {:else if refundable != null && refundable.pool <= 0}
            <Alert.Root>
                <AlertTriangle class="h-4 w-4"/>
                <Alert.Title>{$_('withdrawals.create.poolEmptyTitle', { locale: $lang })}</Alert.Title>
                <Alert.Description>{$_('withdrawals.create.poolEmpty', { locale: $lang, values: { windowDays: refundable.windowDays } })}</Alert.Description>
            </Alert.Root>
        {:else if refundable != null}
            <p class="text-sm">
                {$_('withdrawals.create.poolLine', { locale: $lang, values: { pool: formatSgd(refundable.pool, $lang), windowDays: refundable.windowDays } })}
            </p>
        {/if}
    {:else if method === "PayNow"}
        <Alert.Root>
            <AlertTriangle class="h-4 w-4"/>
            <Alert.Title>{$_('withdrawals.create.importantTitle', { locale: $lang })}</Alert.Title>
            <Alert.Description
            >{$_('withdrawals.create.payNowWarningPrefix', { locale: $lang })}
                <span class="underline"> {$_('withdrawals.create.payNowWarningEmphasis', { locale: $lang })} </span>
                {$_('withdrawals.create.payNowWarningSuffix', { locale: $lang })}
            </Alert.Description
            >
        </Alert.Root>
    {/if}

    <p class="text-center text-sm text-muted-foreground">
        {$_('withdrawals.create.balanceLabel', { locale: $lang, values: { amount: formatSgd(wallet.usable, $lang) } })}
    </p>
    <AmountKeypad bind:value={amountText} {chips} active={dialogOpen} disabled={submitting}
                  label={$_('withdrawals.pieces.amountLabel', { locale: $lang })}>
        <div slot="hint" class="flex min-h-5 flex-col items-center gap-1 text-center text-sm" aria-live="polite">
            {#if amountError}
                <p class="text-destructive" role="alert" data-testid="amount-error">{amountError}</p>
            {:else if showFeeBreakdown}
                <p class="flex items-center gap-1 text-muted-foreground" data-testid="legacy-fee-line">
                    {$_('withdrawals.create.youReceiveAfterFee', { locale: $lang, values: { net: formatSgd(netAmount, $lang), desc: feeDesc } })}
                    <InfoTip label={$_('withdrawals.create.feeTooltip', { locale: $lang, values: { desc: feeDesc } })}>
                        {$_('withdrawals.create.feeTooltip', { locale: $lang, values: { desc: feeDesc } })}
                    </InfoTip>
                </p>
            {/if}
            <!-- zinc #107: the minimum withdrawal; the whole usable balance is always allowed -->
            <p class="text-xs text-muted-foreground" data-testid="minimum-hint">
                {$_('withdrawals.create.minimumHint', { locale: $lang, values: { minimum: formatSgd(minimum, $lang) } })}
            </p>
        </div>
    </AmountKeypad>

    {#if method === "PayNow"}
        <div class="flex flex-col gap-1 rounded-2xl border border-border p-3">
            <p class="text-sm font-semibold text-foreground">{$_('withdrawals.pieces.details.title', { locale: $lang })}</p>
            <Validation {errors} {taints} path="payNowNumber">
                <Input class="h-11"
                       inputmode="tel"
                       placeholder={$_('withdrawals.create.payNowPlaceholder', { locale: $lang })}
                       bind:value={val.payNowNumber}
                       on:input={onChange("payNowNumber")}
                />
            </Validation>
            <!-- the PayNow account holder's legal name: Airwallex matches it
                 against the bank account, so a wrong one can fail the payout -->
            <Validation {errors} {taints} path="payeeName" errorId="withdraw-payee-error-{userId}">
                <label for="withdraw-payee-name-{userId}" class="text-sm font-medium text-foreground">
                    {$_('withdrawals.create.payeeLabel', { locale: $lang })}
                </label>
                <Input
                        id="withdraw-payee-name-{userId}"
                        class="h-11"
                        type="text"
                        autocomplete="name"
                        maxlength={200}
                        aria-describedby={payeeDescribedBy}
                        aria-invalid={serverPayeeError != null || payeeClientError}
                        bind:value={val.payeeName}
                        on:input={onPayeeInput}
                />
                <p id="withdraw-payee-hint-{userId}" class="text-xs text-muted-foreground">
                    {$_('withdrawals.create.payeeHint', { locale: $lang })}
                </p>
                {#if serverPayeeError}
                    <p id="withdraw-payee-server-error-{userId}" class="text-xs text-destructive" role="alert">
                        {$_(serverPayeeError === 'required' ? 'withdrawals.create.payeeServerRequired' : 'withdrawals.create.payeeServerInvalid', { locale: $lang })}
                    </p>
                {/if}
            </Validation>
        </div>
    {/if}

    <Button class="h-14 w-full rounded-2xl text-base font-semibold [@media(max-height:640px)]:h-12" data-testid="legacy-confirm"
            on:click={submit} disabled={submitting || !isValid || !methodAvailable}>
        {#if submitting}
            <LucideLoader class="mr-2 h-4 w-4 animate-spin" aria-hidden="true"/>
        {/if}
        {submitLabel}
    </Button>
    <p class="text-center text-xs text-muted-foreground">
        {$_('withdrawals.create.durationPrefix', { locale: $lang })}
        <span class="underline">{$_('withdrawals.create.durationEmphasis', { locale: $lang })}</span>
        {$_('withdrawals.create.durationSuffix', { locale: $lang })}
    </p>
</BottomSheet>
