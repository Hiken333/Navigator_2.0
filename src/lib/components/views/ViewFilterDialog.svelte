<script lang="ts">
	import { tick } from "svelte";
	import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import Trash2Icon from "@lucide/svelte/icons/trash-2";
	import { VIEW_ROWS_LIMIT } from "$lib/api/views";
	import { Button } from "$lib/components/ui/button";
	import { Checkbox } from "$lib/components/ui/checkbox";
	import * as Collapsible from "$lib/components/ui/collapsible";
	import * as Dialog from "$lib/components/ui/dialog";
	import * as Field from "$lib/components/ui/field";
	import { Input } from "$lib/components/ui/input";
	import { Kbd } from "$lib/components/ui/kbd";
	import { Label } from "$lib/components/ui/label";
	import * as Select from "$lib/components/ui/select";
	import { Separator } from "$lib/components/ui/separator";
	import { Spinner } from "$lib/components/ui/spinner";
	import { Textarea } from "$lib/components/ui/textarea";
	import * as ToggleGroup from "$lib/components/ui/toggle-group";
	import { cn } from "$lib/utils";
	import {
		cloneViewFilter,
		createEmptyViewFilter,
		createFilterCondition,
		defaultCaseInsensitiveForColumn,
		defaultOperatorForColumn,
		FILTER_OPERATORS,
		hasActiveFilter,
		hasCustomRowsLimit,
		hasValidationErrors,
		operatorMeta,
		pickDefaultFilterColumn,
		ROWS_LIMIT_PRESETS,
		validateViewFilter,
		type FilterCondition,
		type FilterOperator,
		type FilterValidationErrors,
		type ViewFilterSpec,
	} from "./viewFilter";
	import type { GridColumn } from "./views";

	let {
		open = $bindable(false),
		viewLabelText,
		viewShortName,
		columns,
		filter,
		baseRowCount,
		applying = false,
		onApply,
		onReset,
	}: {
		open?: boolean;
		viewLabelText: string;
		viewShortName: string;
		columns: GridColumn[];
		filter: ViewFilterSpec;
		baseRowCount: number;
		applying?: boolean;
		onApply: (nextFilter: ViewFilterSpec) => Promise<void> | void;
		onReset: () => Promise<void> | void;
	} = $props();

	let draft = $state<ViewFilterSpec>(createEmptyViewFilter());
	let rowsLimitText = $state(String(VIEW_ROWS_LIMIT));
	let advancedOpen = $state(false);
	let errors = $state<FilterValidationErrors>({});
	let conditionsList = $state<HTMLDivElement | null>(null);
	let wasOpen = false;

	let columnByFilterName = $derived(
		new Map(columns.map((column) => [column.filterName, column])),
	);
	let columnCodesHint = $derived.by(() => {
		const sample = columns.slice(0, 6).map((column) => `${column.filterName} (${column.title})`);
		if (columns.length > 6) sample.push("…");
		return sample.join(", ");
	});
	let canReset = $derived(
		hasActiveFilter(filter) || hasActiveFilter(draft) || draft.conditions.some((c) => c.value.trim()),
	);
	let localModeLabel = $derived(
		baseRowCount > 0
			? `В загруженных (${baseRowCount.toLocaleString("ru-RU")})`
			: "В загруженных",
	);

	$effect(() => {
		if (open && !wasOpen) {
			wasOpen = true;
			const next = cloneViewFilter(filter);
			if (next.conditions.length === 0 && columns.length > 0) {
				next.conditions = [createFilterCondition(pickDefaultFilterColumn(columns))];
			}
			draft = next;
			rowsLimitText = String(next.rowsLimit);
			advancedOpen = Boolean(
				next.objectId.trim() || next.extraFilter.trim() || hasCustomRowsLimit(next),
			);
			errors = {};
			void tick().then(() => {
				const input = conditionsList?.querySelector<HTMLInputElement>("[data-filter-value]");
				input?.focus();
				input?.select();
			});
			return;
		}
		if (!open && wasOpen) {
			wasOpen = false;
		}
	});

	function columnTitle(filterName: string) {
		return columnByFilterName.get(filterName)?.title ?? filterName;
	}

	function onScopeChange(nextValue: string) {
		if (nextValue === "server" || nextValue === "local") {
			draft.scope = nextValue;
			errors = { ...errors, rowsLimit: undefined };
		}
	}

	function onCombinatorChange(nextValue: string) {
		if (nextValue === "and" || nextValue === "or") {
			draft.combinator = nextValue;
		}
	}

	function onColumnChange(condition: FilterCondition, nextColumnName: string) {
		condition.columnName = nextColumnName;
		if (!condition.value.trim()) {
			const column = columnByFilterName.get(nextColumnName);
			condition.operator = defaultOperatorForColumn(column);
			condition.caseInsensitive = defaultCaseInsensitiveForColumn(column);
		}
	}

	function onOperatorChange(condition: FilterCondition, nextOperator: string) {
		const op = nextOperator as FilterOperator;
		condition.operator = op;
		const meta = operatorMeta(op);
		if (!meta.requiresValue) {
			condition.value = "";
		}
		if (!meta.supportsCaseInsensitive) {
			condition.caseInsensitive = false;
		}
	}

	function addCondition() {
		const used = new Set(draft.conditions.map((condition) => condition.columnName));
		const unused = columns.find((column) => !used.has(column.filterName));
		const targetColumn = unused ?? pickDefaultFilterColumn(columns);
		draft.conditions = [...draft.conditions, createFilterCondition(targetColumn)];
	}

	function removeCondition(id: string) {
		draft.conditions = draft.conditions.filter((condition) => condition.id !== id);
	}

	function syncRowsLimitFromInput() {
		const trimmed = rowsLimitText.trim();
		if (!trimmed) {
			draft.rowsLimit = VIEW_ROWS_LIMIT;
			return;
		}
		const parsed = Number(trimmed);
		draft.rowsLimit = Number.isInteger(parsed) ? parsed : Number.NaN;
		if (errors.rowsLimit) errors = { ...errors, rowsLimit: undefined };
	}

	function onRowsLimitPresetChange(nextValue: string) {
		if (!nextValue) return;
		const limit = Number(nextValue);
		if (!Number.isInteger(limit)) return;
		draft.rowsLimit = limit;
		rowsLimitText = String(limit);
		if (errors.rowsLimit) errors = { ...errors, rowsLimit: undefined };
	}

	function valuePlaceholder(operator: FilterOperator, requiresValue: boolean) {
		if (!requiresValue) return "Не требуется";
		if (operator === "like" || operator === "notLike") return "Маска (% и _)";
		return "Значение";
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		syncRowsLimitFromInput();
		const nextErrors = validateViewFilter(draft);
		errors = nextErrors;
		if (hasValidationErrors(nextErrors)) {
			advancedOpen = true;
			return;
		}
		await onApply(cloneViewFilter(draft));
		open = false;
	}

	async function handleReset() {
		await onReset();
		open = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="gap-4 p-5 sm:max-w-2xl">
		<Dialog.Header class="gap-1">
			<div class="flex items-center gap-2 pr-6">
				<Dialog.Title class="text-sm font-medium">Условия отбора</Dialog.Title>
				<Kbd>Alt+3</Kbd>
			</div>
			<Dialog.Description class="truncate text-xs">
				{viewLabelText} ({viewShortName})
			</Dialog.Description>
		</Dialog.Header>

		<form class="flex min-w-0 flex-col gap-4" onsubmit={handleSubmit}>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					<span class="text-xs text-muted-foreground">Область</span>
					<ToggleGroup.Root
						type="single"
						variant="outline"
						size="sm"
						bind:value={() => draft.scope, onScopeChange}
						aria-label="Режим фильтрации"
					>
						<ToggleGroup.Item value="server" class="h-7 px-2.5 text-xs">
							На сервере (2MCA)
						</ToggleGroup.Item>
						<ToggleGroup.Item value="local" class="h-7 px-2.5 text-xs">
							{localModeLabel}
						</ToggleGroup.Item>
					</ToggleGroup.Root>
				</div>

				{#if draft.conditions.length > 1}
					<div class="flex items-center gap-2">
						<span class="text-xs text-muted-foreground">Связка</span>
						<ToggleGroup.Root
							type="single"
							variant="outline"
							size="sm"
							bind:value={() => draft.combinator, onCombinatorChange}
							aria-label="Логическая связка условий"
						>
							<ToggleGroup.Item value="and" class="h-7 px-2 text-xs">
								И (AND)
							</ToggleGroup.Item>
							<ToggleGroup.Item value="or" class="h-7 px-2 text-xs">
								ИЛИ (OR)
							</ToggleGroup.Item>
						</ToggleGroup.Root>
					</div>
				{/if}
			</div>

			<div class="flex flex-col gap-2">
				{#if draft.conditions.length === 0}
					<p class="rounded-md border border-dashed px-3 py-3 text-xs text-muted-foreground">
						Условия по колонкам не заданы. Добавьте условие или укажите параметры ниже.
					</p>
				{:else}
					<div
						bind:this={conditionsList}
						class="flex max-h-64 flex-col gap-2 overflow-y-auto pr-1"
					>
						{#each draft.conditions as condition, index (condition.id)}
							{@const opMeta = operatorMeta(condition.operator)}
							{@const ciId = `filter-ci-${condition.id}`}
							<div class="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
								<Select.Root
									type="single"
									value={condition.columnName}
									onValueChange={(value) => onColumnChange(condition, value)}
								>
									<Select.Trigger
										size="sm"
										class="w-full text-xs sm:w-44 sm:shrink-0"
										aria-label="Колонка для условия {index + 1}"
									>
										<span class="truncate">{columnTitle(condition.columnName)}</span>
									</Select.Trigger>
									<Select.Content class="max-h-72">
										<Select.Group>
											{#each columns as column (column.id)}
												<Select.Item
													value={column.filterName}
													label={column.title}
													class="text-xs"
												>
													<span class="truncate">{column.title}</span>
													<span class="ml-auto pl-2 font-mono text-[11px] text-muted-foreground">
														{column.filterName}
													</span>
												</Select.Item>
											{/each}
										</Select.Group>
									</Select.Content>
								</Select.Root>

								<Select.Root
									type="single"
									value={condition.operator}
									onValueChange={(value) => onOperatorChange(condition, value)}
								>
									<Select.Trigger
										size="sm"
										class="w-full text-xs sm:w-40 sm:shrink-0"
										aria-label="Оператор для условия {index + 1}"
									>
										<span class="truncate">{opMeta.label}</span>
									</Select.Trigger>
									<Select.Content class="max-h-72">
										<Select.Group>
											{#each FILTER_OPERATORS as op (op.value)}
												<Select.Item value={op.value} label={op.label} class="text-xs">
													{op.label}
												</Select.Item>
											{/each}
										</Select.Group>
									</Select.Content>
								</Select.Root>

								<Input
									data-filter-value=""
									bind:value={condition.value}
									disabled={!opMeta.requiresValue}
									placeholder={valuePlaceholder(condition.operator, opMeta.requiresValue)}
									autocomplete="off"
									aria-label="Значение для условия {index + 1}"
									class="h-8 min-w-0 flex-1 text-xs"
								/>

								<div
									title="Без учёта регистра (CaseInsensitiveFilter)"
									class={cn(
										"flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs text-muted-foreground select-none",
										!opMeta.supportsCaseInsensitive && "opacity-50",
									)}
								>
									<Checkbox
										id={ciId}
										bind:checked={condition.caseInsensitive}
										disabled={!opMeta.supportsCaseInsensitive}
										aria-label="Без учёта регистра для условия {index + 1}"
									/>
									<Label
										for={ciId}
										class={cn(
											"cursor-pointer text-xs font-normal text-muted-foreground",
											!opMeta.supportsCaseInsensitive && "cursor-not-allowed",
										)}
									>
										Аа
									</Label>
								</div>

								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									aria-label="Удалить условие {index + 1}"
									onclick={() => removeCondition(condition.id)}
								>
									<Trash2Icon />
								</Button>
							</div>
						{/each}
					</div>
				{/if}

				<div class="flex items-center justify-between gap-2">
					<Button
						type="button"
						variant="outline"
						size="xs"
						disabled={columns.length === 0}
						onclick={addCondition}
					>
						<PlusIcon data-icon="inline-start" />
						Добавить условие
					</Button>
					<p class="text-xs text-muted-foreground">
						Флажок «Аа» отключает учёт регистра
					</p>
				</div>
			</div>

			<Separator />

			<Collapsible.Root bind:open={advancedOpen}>
				<Collapsible.Trigger>
					{#snippet child({ props })}
						<Button
							type="button"
							variant="ghost"
							size="xs"
							class="w-full justify-between px-1 text-xs text-muted-foreground hover:text-foreground"
							{...props}
						>
							<span>Дополнительные параметры (ID объекта, лимит, SQL)</span>
							<ChevronDownIcon
								class={cn(
									"transition-transform duration-150 motion-reduce:transition-none",
									advancedOpen && "rotate-180",
								)}
							/>
						</Button>
					{/snippet}
				</Collapsible.Trigger>

				<Collapsible.Content class="pt-3">
					<Field.FieldGroup class="gap-3">
						<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<Field.Field data-invalid={Boolean(errors.objectId) || undefined}>
								<Field.FieldLabel for="view-filter-object-id" class="text-xs">
									ID объекта (ObjectFilter)
								</Field.FieldLabel>
								<Input
									id="view-filter-object-id"
									bind:value={draft.objectId}
									inputmode="numeric"
									autocomplete="off"
									placeholder="Например, 10088535"
									aria-invalid={Boolean(errors.objectId) || undefined}
									aria-describedby={errors.objectId ? "view-filter-object-id-error" : undefined}
									oninput={() => {
										if (errors.objectId) errors = { ...errors, objectId: undefined };
									}}
									class="h-8 text-xs tabular-nums"
								/>
								{#if errors.objectId}
									<Field.FieldError id="view-filter-object-id-error" class="text-xs">
										{errors.objectId}
									</Field.FieldError>
								{/if}
							</Field.Field>

							<Field.Field
								data-invalid={Boolean(errors.rowsLimit) || undefined}
								data-disabled={draft.scope === "local" || undefined}
							>
								<Field.FieldLabel for="view-filter-rows-limit" class="text-xs">
									Лимит строк (RowsLimit)
								</Field.FieldLabel>
								<div class="flex items-center gap-1.5">
									<Input
										id="view-filter-rows-limit"
										bind:value={rowsLimitText}
										disabled={draft.scope === "local"}
										inputmode="numeric"
										autocomplete="off"
										aria-invalid={Boolean(errors.rowsLimit) || undefined}
										aria-describedby={errors.rowsLimit
											? "view-filter-rows-limit-error"
											: undefined}
										oninput={syncRowsLimitFromInput}
										class="h-8 text-xs tabular-nums"
									/>
									<ToggleGroup.Root
										type="single"
										variant="outline"
										size="sm"
										disabled={draft.scope === "local"}
										bind:value={() => String(draft.rowsLimit), onRowsLimitPresetChange}
										aria-label="Быстрый выбор лимита строк"
										class="shrink-0"
									>
										{#each ROWS_LIMIT_PRESETS as preset (preset)}
											<ToggleGroup.Item
												value={String(preset)}
												class="h-8 px-1.5 text-xs tabular-nums"
											>
												{preset}
											</ToggleGroup.Item>
										{/each}
									</ToggleGroup.Root>
								</div>
								{#if errors.rowsLimit}
									<Field.FieldError id="view-filter-rows-limit-error" class="text-xs">
										{errors.rowsLimit}
									</Field.FieldError>
								{/if}
							</Field.Field>
						</div>

						<Field.Field data-disabled={draft.scope === "local" || undefined}>
							<Field.FieldLabel for="view-filter-extra-sql" class="text-xs">
								SQL-условие (ExtraFilter)
							</Field.FieldLabel>
							<Textarea
								id="view-filter-extra-sql"
								bind:value={draft.extraFilter}
								disabled={draft.scope === "local"}
								rows={2}
								placeholder="Например, C_1 = 'ПРОДУКТЫ' AND C_7 = '1'"
								class="min-h-14 font-mono text-xs"
							/>
							<Field.FieldDescription class="text-xs">
								{#if draft.scope === "local"}
									SQL-условие выполняется только в режиме «На сервере (2MCA)».
								{:else if columnCodesHint}
									Колонки: {columnCodesHint}
								{/if}
							</Field.FieldDescription>
						</Field.Field>
					</Field.FieldGroup>
				</Collapsible.Content>
			</Collapsible.Root>

			<Dialog.Footer class="flex-row items-center justify-between gap-2 pt-1 sm:justify-between">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					disabled={applying || !canReset}
					onclick={handleReset}
				>
					Сбросить
				</Button>
				<div class="flex items-center gap-2">
					<Dialog.Close>
						{#snippet child({ props })}
							<Button type="button" variant="outline" size="sm" disabled={applying} {...props}>
								Отмена
							</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" size="sm" disabled={applying}>
						{#if applying}
							<Spinner data-icon="inline-start" />
							Отбор…
						{:else}
							Применить
						{/if}
					</Button>
				</div>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
