<script lang="ts">
	import FunnelIcon from "@lucide/svelte/icons/funnel";
	import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
	import XIcon from "@lucide/svelte/icons/x";
	import { VIEW_ROWS_LIMIT } from "$lib/api/views";
	import * as Alert from "$lib/components/ui/alert";
	import { Badge } from "$lib/components/ui/badge";
	import { Button } from "$lib/components/ui/button";
	import * as Empty from "$lib/components/ui/empty";
	import { Kbd } from "$lib/components/ui/kbd";
	import { Skeleton } from "$lib/components/ui/skeleton";
	import {
		applyTabFilter,
		cancelTabGridRequest,
		getTabViewLayout,
		refreshTabView,
		resetTabFilter,
		saveTabViewLayout,
		selectTabRow,
		selectTabView,
		type WorkspaceTabState,
	} from "$lib/stores/workspaceTabs";
	import ViewFilterDialog from "./ViewFilterDialog.svelte";
	import ViewGrid from "./ViewGrid.svelte";
	import ViewSwitcher from "./ViewSwitcher.svelte";
	import {
		activeConditions,
		activeFilterCount,
		cloneViewFilter,
		hasActiveFilter,
		removeFilterChip,
		summarizeViewFilter,
		type FilterChip,
		type ViewFilterSpec,
	} from "./viewFilter";
	import { viewLabel } from "./views";

	let {
		tab,
	}: {
		tab: WorkspaceTabState;
	} = $props();

	let filterOpen = $state(false);

	let selectedView = $derived(
		tab.views.find((view) => view.id === tab.selectedViewId) ?? null,
	);
	let filterActive = $derived(hasActiveFilter(tab.filter));
	let filterCount = $derived(activeFilterCount(tab.filter));
	let filterChips = $derived(summarizeViewFilter(tab.filter, tab.columns));
	let multiCondition = $derived(activeConditions(tab.filter).length > 1);
	let canFilter = $derived(
		Boolean(selectedView) && !tab.viewsLoading && tab.columns.length > 0,
	);
	let savedLayout = $derived(
		getTabViewLayout(tab.id, selectedView?.id ?? null),
	);
	let rowCountLabel = $derived.by(() => {
		const shown = tab.rows.length.toLocaleString("ru-RU");
		if (filterActive && tab.filter.scope === "local") {
			return `${shown} из ${tab.baseRowCount.toLocaleString("ru-RU")} строк (локальный фильтр)`;
		}
		if (filterActive) {
			return `${shown} строк (фильтр на сервере)`;
		}
		if (tab.rows.length >= VIEW_ROWS_LIMIT) {
			return `${shown} строк (лимит ${VIEW_ROWS_LIMIT.toLocaleString("ru-RU")})`;
		}
		return `${shown} строк`;
	});
	let threadLabel = $derived.by(() => {
		if (tab.lastDurationMs === null) return `Поток #${tab.threadId}`;
		const suffix = tab.lastUsedCache ? ", кеш потока" : "";
		return `Поток #${tab.threadId} (${tab.lastDurationMs} мс${suffix})`;
	});

	function onSelectView(viewId: string) {
		filterOpen = false;
		void selectTabView(tab.id, viewId);
	}

	async function onApplyFilter(nextFilter: ViewFilterSpec) {
		await applyTabFilter(tab.id, nextFilter);
	}

	async function onResetFilter() {
		await resetTabFilter(tab.id);
	}

	function onRemoveChip(chip: FilterChip) {
		const next = removeFilterChip(tab.filter, chip);
		void onApplyFilter(next);
	}

	function onSwitchToLocalFilter() {
		const next = cloneViewFilter(tab.filter);
		next.scope = "local";
		next.extraFilter = "";
		void onApplyFilter(next);
	}

	function onWindowKeydown(event: KeyboardEvent) {
		if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
			return;
		if (event.code !== "Digit3" && event.key !== "3") return;
		if (!canFilter) return;
		event.preventDefault();
		filterOpen = !filterOpen;
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

<section class="flex min-h-0 min-w-0 flex-1 flex-col">
	<header class="flex min-w-0 flex-col gap-3 border-b px-4 py-3">
		<div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
			<div class="flex min-w-0 items-baseline gap-2">
				<h1 class="truncate text-sm font-medium">{tab.title}</h1>
				{#if tab.classId}
					<p class="shrink-0 font-mono text-xs text-muted-foreground">
						{tab.classId}
					</p>
				{/if}
			</div>

			<div class="flex shrink-0 flex-wrap items-center gap-2">
				{#if selectedView}
					{#if tab.gridLoading}
						<Button
							type="button"
							variant="outline"
							size="xs"
							onclick={() => cancelTabGridRequest(tab.id)}
						>
							<XIcon data-icon="inline-start" />
							Отменить
						</Button>
					{:else}
						<Button
							type="button"
							variant="outline"
							size="icon-xs"
							aria-label="Обновить представление"
							title="Обновить представление"
							onclick={() => void refreshTabView(tab.id)}
						>
							<RefreshCwIcon aria-hidden="true" />
						</Button>
					{/if}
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
							<Badge
								variant="default"
								class="h-4 px-1.5 text-[10px]"
							>
								{filterCount}
							</Badge>
						{/if}
						<Kbd class="h-4 px-1 text-[10px]">Alt+3</Kbd>
					</Button>
				{/if}
			</div>
		</div>

		{#if tab.workerStatus === "error" && tab.workerError}
			<Alert.Root variant="destructive">
				<Alert.Title class="text-xs">
					Ошибка рабочего потока #{tab.threadId}
				</Alert.Title>
				<Alert.Description class="text-xs">
					{tab.workerError}
				</Alert.Description>
			</Alert.Root>
		{/if}

		{#if tab.viewsLoading}
			<div class="flex gap-1.5">
				{#each { length: 4 } as _, index (index)}
					<Skeleton class="h-6 w-28" />
				{/each}
			</div>
		{:else if tab.viewsError}
			<Alert.Root variant="destructive">
				<Alert.Title>Представления недоступны</Alert.Title>
				<Alert.Description>{tab.viewsError}</Alert.Description>
			</Alert.Root>
		{:else if tab.views.length === 0}
			<Empty.Root class="gap-1 border-0 p-0">
				<Empty.Header>
					<Empty.Title class="text-sm">
						Нет представлений
					</Empty.Title>
					<Empty.Description class="text-xs">
						У класса нет доступных представлений.
					</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{:else}
			{#key `${tab.id}:${tab.classId}`}
				<ViewSwitcher
					views={tab.views}
					selectedViewId={tab.selectedViewId}
					onSelect={onSelectView}
				/>
			{/key}
		{/if}

		{#if filterActive && filterChips.length > 0}
			<div
				class="flex flex-wrap items-center gap-1.5"
				aria-label="Активные условия отбора"
			>
				<Badge variant="outline" class="text-[11px]">
					{tab.filter.scope === "local" ? "Локально" : "Сервер 2MCA"}
				</Badge>
				{#if multiCondition}
					<Badge variant="outline" class="text-[11px]">
						{tab.filter.combinator === "or" ? "ИЛИ" : "И"}
					</Badge>
				{/if}
				{#each filterChips as chip (chip.key)}
					<Badge
						variant="secondary"
						class="max-w-xs gap-1 pr-1 text-[11px]"
					>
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
				<Button
					type="button"
					variant="ghost"
					size="xs"
					onclick={onResetFilter}
				>
					Сбросить
				</Button>
			</div>
		{/if}
	</header>

	{#if tab.gridError}
		<div class="flex flex-col gap-3 p-4">
			<Alert.Root variant="destructive">
				<Alert.Title>Не удалось показать данные</Alert.Title>
				<Alert.Description>{tab.gridError}</Alert.Description>
			</Alert.Root>
			{#if filterActive}
				<div class="flex items-center gap-2">
					<Button
						type="button"
						variant="outline"
						size="xs"
						onclick={() => (filterOpen = true)}
					>
						Изменить фильтр (Alt+3)
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="xs"
						onclick={onResetFilter}
					>
						Сбросить фильтр
					</Button>
				</div>
			{/if}
		</div>
	{:else if selectedView || tab.gridLoading}
		<div class="min-h-0 min-w-0 flex-1" aria-busy={tab.gridLoading}>
			{#key `${tab.id}:${selectedView?.id ?? tab.classId}`}
				<ViewGrid
					columns={tab.columns}
					rows={tab.rows}
					loading={tab.gridLoading}
					filtered={filterActive}
					filterScope={tab.filter.scope}
					baseRowCount={tab.baseRowCount}
					selectedObjectId={tab.selectedRowObjectId}
					initialWidths={savedLayout.columnWidths}
					initialScroll={savedLayout.scroll}
					onSelectRow={(objectId) => selectTabRow(tab.id, objectId)}
					onWidthsChange={(columnWidths) =>
						saveTabViewLayout(tab.id, selectedView?.id ?? null, {
							columnWidths,
						})}
					onScrollChange={(scroll) =>
						saveTabViewLayout(tab.id, selectedView?.id ?? null, {
							scroll,
						})}
					onOpenFilter={() => (filterOpen = true)}
					{onResetFilter}
					{onSwitchToLocalFilter}
				/>
			{/key}
		</div>
	{/if}

	<footer
		class="flex items-center justify-between gap-3 border-t px-4 py-2 text-xs text-muted-foreground"
	>
		<div class="flex min-w-0 items-center gap-2">
			<p class="truncate">
				{#if selectedView}
					{viewLabel(selectedView)} ({selectedView.shortName})
				{:else}
					Представление
				{/if}
			</p>
			{#if tab.selectedRowObjectId}
				<Badge variant="outline" class="shrink-0 font-mono text-[11px]">
					ID {tab.selectedRowObjectId}
				</Badge>
			{/if}
		</div>
		<div class="flex shrink-0 items-center gap-3 tabular-nums">
			<span class="font-mono text-[11px]">{threadLabel}</span>
			{#if !tab.gridLoading && tab.columns.length > 0}
				<span>{rowCountLabel}</span>
			{/if}
		</div>
	</footer>
</section>

{#if selectedView}
	<ViewFilterDialog
		bind:open={filterOpen}
		viewLabelText={viewLabel(selectedView)}
		viewShortName={selectedView.shortName}
		columns={tab.columns}
		filter={tab.filter}
		baseRowCount={tab.baseRowCount}
		applying={tab.gridLoading}
		onApply={onApplyFilter}
		onReset={onResetFilter}
	/>
{/if}
