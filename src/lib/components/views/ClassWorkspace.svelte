<script lang="ts">
	import FunnelIcon from "@lucide/svelte/icons/funnel";
	import XIcon from "@lucide/svelte/icons/x";
	import { VIEW_ROWS_LIMIT } from "$lib/api/views";
	import * as Alert from "$lib/components/ui/alert";
	import { Badge } from "$lib/components/ui/badge";
	import { Button } from "$lib/components/ui/button";
	import * as Empty from "$lib/components/ui/empty";
	import { Kbd } from "$lib/components/ui/kbd";
	import { Skeleton } from "$lib/components/ui/skeleton";
	import {
		applyViewFilter,
		classViews,
		clearClassViews,
		openClassViews,
		resetViewFilter,
		selectClassView,
	} from "$lib/stores/classViews";
	import { session } from "$lib/stores/session";
	import ViewFilterDialog from "./ViewFilterDialog.svelte";
	import ViewGrid from "./ViewGrid.svelte";
	import ViewSwitcher from "./ViewSwitcher.svelte";
	import {
		activeConditions,
		activeFilterCount,
		cloneViewFilter,
		filterGridRowsLocally,
		hasActiveFilter,
		removeFilterChip,
		summarizeViewFilter,
		type FilterChip,
		type ViewFilterSpec,
	} from "./viewFilter";
	import { gridRows, resolveGridColumns, viewLabel } from "./views";

	let {
		classId,
		title,
	}: {
		classId: string;
		title: string;
	} = $props();

	let filterOpen = $state(false);

	let selectedView = $derived(
		$classViews.views.find((view) => view.id === $classViews.selectedViewId) ?? null,
	);
	let schemaRows = $derived(
		$classViews.rows.length > 0 ? $classViews.rows : $classViews.baseRows,
	);
	let columns = $derived(resolveGridColumns($classViews.columns, schemaRows));
	let loadedRows = $derived(gridRows(columns, $classViews.rows));
	let filterActive = $derived(hasActiveFilter($classViews.filter));
	let filterCount = $derived(activeFilterCount($classViews.filter));
	let filterChips = $derived(summarizeViewFilter($classViews.filter, columns));
	let multiCondition = $derived(activeConditions($classViews.filter).length > 1);
	let canFilter = $derived(Boolean(selectedView) && !$classViews.viewsLoading && columns.length > 0);
	let rows = $derived(
		filterActive && $classViews.filter.scope === "local"
			? filterGridRowsLocally(loadedRows, columns, $classViews.filter)
			: loadedRows,
	);
	let rowCountLabel = $derived.by(() => {
		const shown = rows.length.toLocaleString("ru-RU");
		if (filterActive && $classViews.filter.scope === "local") {
			return `${shown} из ${loadedRows.length.toLocaleString("ru-RU")} строк (локальный фильтр)`;
		}
		if (filterActive) {
			return `${shown} строк (фильтр на сервере)`;
		}
		if (rows.length >= VIEW_ROWS_LIMIT) {
			return `${shown} строк (лимит ${VIEW_ROWS_LIMIT.toLocaleString("ru-RU")})`;
		}
		return `${shown} строк`;
	});

	$effect(() => {
		const current = $session;
		const id = classId;
		filterOpen = false;
		if (!current) return;
		void openClassViews(current.sessionId, id);
		return () => {
			clearClassViews();
		};
	});

	function onSelectView(viewId: string) {
		const current = $session;
		if (!current) return;
		filterOpen = false;
		void selectClassView(current.sessionId, viewId);
	}

	async function onApplyFilter(nextFilter: ViewFilterSpec) {
		const current = $session;
		if (!current) return;
		await applyViewFilter(current.sessionId, nextFilter);
	}

	async function onResetFilter() {
		const current = $session;
		if (!current) return;
		await resetViewFilter(current.sessionId);
	}

	function onRemoveChip(chip: FilterChip) {
		const next = removeFilterChip($classViews.filter, chip);
		void onApplyFilter(next);
	}

	function onSwitchToLocalFilter() {
		const next = cloneViewFilter($classViews.filter);
		next.scope = "local";
		next.extraFilter = "";
		void onApplyFilter(next);
	}

	function onWindowKeydown(event: KeyboardEvent) {
		if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		if (event.code !== "Digit3" && event.key !== "3") return;
		if (!canFilter) return;
		event.preventDefault();
		filterOpen = !filterOpen;
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

<section class="flex min-h-0 min-w-0 flex-1 flex-col">
	<header class="flex min-w-0 flex-col gap-3 border-b px-4 py-3">
		<div class="flex min-w-0 items-center justify-between gap-3">
			<div class="flex min-w-0 items-baseline gap-2">
				<h1 class="truncate text-sm font-medium">{title}</h1>
				<p class="shrink-0 font-mono text-xs text-muted-foreground">{classId}</p>
			</div>
			{#if selectedView}
				<Button
					type="button"
					variant={filterActive ? "secondary" : "outline"}
					size="xs"
					disabled={!canFilter}
					onclick={() => (filterOpen = true)}
				>
					<FunnelIcon data-icon="inline-start" />
					Фильтр
					{#if filterCount > 0}
						<Badge variant="default" class="h-4 px-1.5 text-[10px]">{filterCount}</Badge>
					{/if}
					<Kbd class="h-4 px-1 text-[10px]">Alt+3</Kbd>
				</Button>
			{/if}
		</div>
		{#if $classViews.viewsLoading}
			<div class="flex gap-1.5">
				{#each { length: 4 } as _, index (index)}
					<Skeleton class="h-6 w-28" />
				{/each}
			</div>
		{:else if $classViews.viewsError}
			<Alert.Root variant="destructive">
				<Alert.Title>Представления недоступны</Alert.Title>
				<Alert.Description>{$classViews.viewsError}</Alert.Description>
			</Alert.Root>
		{:else if $classViews.views.length === 0}
			<Empty.Root class="gap-1 border-0 p-0">
				<Empty.Header>
					<Empty.Title class="text-sm">Нет представлений</Empty.Title>
					<Empty.Description class="text-xs">
						У класса нет доступных представлений.
					</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{:else}
			{#key classId}
				<ViewSwitcher
					views={$classViews.views}
					selectedViewId={$classViews.selectedViewId}
					onSelect={onSelectView}
				/>
			{/key}
		{/if}
		{#if filterActive && filterChips.length > 0}
			<div class="flex flex-wrap items-center gap-1.5" aria-label="Активные условия отбора">
				<Badge variant="outline" class="text-[11px]">
					{$classViews.filter.scope === "local" ? "Локально" : "Сервер 2MCA"}
				</Badge>
				{#if multiCondition}
					<Badge variant="outline" class="text-[11px]">
						{$classViews.filter.combinator === "or" ? "ИЛИ" : "И"}
					</Badge>
				{/if}
				{#each filterChips as chip (chip.key)}
					<Badge variant="secondary" class="max-w-xs gap-1 pr-1 text-[11px]">
						<span class="truncate">{chip.label}</span>
						<button
							type="button"
							aria-label="Убрать условие: {chip.label}"
							class="inline-flex size-3.5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-background/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
							onclick={() => onRemoveChip(chip)}
						>
							<XIcon class="size-2.5" aria-hidden="true" />
						</button>
					</Badge>
				{/each}
				<Button type="button" variant="ghost" size="xs" onclick={onResetFilter}>
					Сбросить
				</Button>
			</div>
		{/if}
	</header>

	{#if $classViews.gridError}
		<div class="flex flex-col gap-3 p-4">
			<Alert.Root variant="destructive">
				<Alert.Title>Не удалось показать данные</Alert.Title>
				<Alert.Description>{$classViews.gridError}</Alert.Description>
			</Alert.Root>
			{#if filterActive}
				<div class="flex items-center gap-2">
					<Button type="button" variant="outline" size="xs" onclick={() => (filterOpen = true)}>
						Изменить фильтр (Alt+3)
					</Button>
					<Button type="button" variant="ghost" size="xs" onclick={onResetFilter}>
						Сбросить фильтр
					</Button>
				</div>
			{/if}
		</div>
	{:else if selectedView || $classViews.gridLoading}
		<div class="min-h-0 min-w-0 flex-1" aria-busy={$classViews.gridLoading}>
			{#key selectedView?.id ?? classId}
				<ViewGrid
					{columns}
					{rows}
					loading={$classViews.gridLoading}
					filtered={filterActive}
					filterScope={$classViews.filter.scope}
					baseRowCount={$classViews.baseRows.length}
					onOpenFilter={() => (filterOpen = true)}
					onResetFilter={onResetFilter}
					onSwitchToLocalFilter={onSwitchToLocalFilter}
				/>
			{/key}
		</div>
		{#if !$classViews.gridLoading && columns.length > 0}
			<footer
				class="flex items-center justify-between gap-3 border-t px-4 py-2 text-xs text-muted-foreground"
			>
				<p class="truncate">
					{selectedView ? viewLabel(selectedView) : "Представление"}
					{#if selectedView}
						<span>({selectedView.shortName})</span>
					{/if}
				</p>
				<p class="shrink-0 tabular-nums">{rowCountLabel}</p>
			</footer>
		{/if}
	{/if}
</section>

{#if selectedView}
	<ViewFilterDialog
		bind:open={filterOpen}
		viewLabelText={viewLabel(selectedView)}
		viewShortName={selectedView.shortName}
		{columns}
		filter={$classViews.filter}
		baseRowCount={$classViews.baseRows.length}
		applying={$classViews.gridLoading}
		onApply={onApplyFilter}
		onReset={onResetFilter}
	/>
{/if}
