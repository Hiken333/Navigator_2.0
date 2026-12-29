<script lang="ts">
	import { Button } from "$lib/components/ui/button";
	import * as Empty from "$lib/components/ui/empty";
	import { Skeleton } from "$lib/components/ui/skeleton";
	import * as Table from "$lib/components/ui/table";
	import { cn } from "$lib/utils";
	import type { FilterScope } from "./viewFilter";
	import {
		cellAlignClass,
		clampColumnWidth,
		clampFitColumnWidth,
		GRID_COLUMN_CHROME,
		GRID_COLUMN_STEP,
		type GridColumn,
		type GridRow,
	} from "./views";

	let {
		columns,
		rows,
		loading = false,
		filtered = false,
		filterScope = "server",
		baseRowCount = 0,
		selectedObjectId = null,
		initialWidths,
		initialScroll,
		onSelectRow,
		onWidthsChange,
		onScrollChange,
		onOpenFilter,
		onResetFilter,
		onSwitchToLocalFilter,
	}: {
		columns: GridColumn[];
		rows: GridRow[];
		loading?: boolean;
		filtered?: boolean;
		filterScope?: FilterScope;
		baseRowCount?: number;
		selectedObjectId?: string | null;
		initialWidths?: Record<string, number>;
		initialScroll?: { left: number; top: number };
		onSelectRow?: (objectId: string | null) => void;
		onWidthsChange?: (widths: Record<string, number>) => void;
		onScrollChange?: (scroll: { left: number; top: number }) => void;
		onOpenFilter?: () => void;
		onResetFilter?: () => void;
		onSwitchToLocalFilter?: () => void;
	} = $props();

	const ROW_HEIGHT = 32;
	const OVERSCAN = 12;
	const DEFAULT_VIEWPORT_HEIGHT = 600;

	let grid: HTMLTableElement | null = null;
	let scrollRestored = false;
	let viewportHeight = $state(DEFAULT_VIEWPORT_HEIGHT);
	let liveScrollTop = $state<number | null>(null);
	let widths = $state<Record<string, number>>({});
	let resizing = $state(false);
	let drag: {
		id: string;
		index: number;
		originX: number;
		originWidth: number;
	} | null = null;

	let totalRows = $derived(rows.length);
	let maxScrollTop = $derived(
		Math.max(0, totalRows * ROW_HEIGHT - viewportHeight),
	);
	let effectiveScrollTop = $derived(
		Math.min(liveScrollTop ?? initialScroll?.top ?? 0, maxScrollTop),
	);
	let startIndex = $derived(
		Math.max(0, Math.floor(effectiveScrollTop / ROW_HEIGHT) - OVERSCAN),
	);
	let endIndex = $derived(
		Math.min(
			totalRows,
			Math.ceil((effectiveScrollTop + viewportHeight) / ROW_HEIGHT) +
				OVERSCAN,
		),
	);
	let visibleRows = $derived(rows.slice(startIndex, endIndex));
	let topSpacerHeight = $derived(startIndex * ROW_HEIGHT);
	let bottomSpacerHeight = $derived((totalRows - endIndex) * ROW_HEIGHT);
	let alignClasses = $derived(
		columns.map((column) => cellAlignClass(column.align)),
	);

	function notifyWidths() {
		onWidthsChange?.({ ...initialWidths, ...widths });
	}

	function columnWidth(column: GridColumn) {
		return (
			widths[column.id] ?? initialWidths?.[column.id] ?? column.minWidth
		);
	}

	function paintColumn(index: number, px: number) {
		const node = grid;
		if (!node) return;
		node.style.setProperty(`--c${index}`, `${px}px`);
		let sum = 0;
		for (let cursor = 0; cursor < columns.length; cursor += 1) {
			sum +=
				Number.parseFloat(
					node.style.getPropertyValue(`--c${cursor}`),
				) || 0;
		}
		node.style.setProperty("--grid-width", `${sum}px`);
	}

	function applyColumnVars(node: HTMLTableElement) {
		let sum = 0;
		for (const [index, column] of columns.entries()) {
			const px = columnWidth(column);
			sum += px;
			node.style.setProperty(`--c${index}`, `${px}px`);
		}
		node.style.setProperty("--grid-width", `${sum}px`);
	}

	function setColumnWidth(id: string, width: number) {
		widths[id] = clampColumnWidth(width);
		notifyWidths();
	}

	function onResizePointerDown(
		event: PointerEvent & { currentTarget: HTMLButtonElement },
		column: GridColumn,
		index: number,
	) {
		event.preventDefault();
		event.stopPropagation();
		resizing = true;
		drag = {
			id: column.id,
			index,
			originX: event.clientX,
			originWidth: columnWidth(column),
		};
		event.currentTarget.setPointerCapture(event.pointerId);
	}

	function onResizePointerMove(
		event: PointerEvent & { currentTarget: HTMLButtonElement },
	) {
		if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId))
			return;
		paintColumn(
			drag.index,
			clampColumnWidth(drag.originWidth + event.clientX - drag.originX),
		);
	}

	function onResizePointerUp(
		event: PointerEvent & { currentTarget: HTMLButtonElement },
	) {
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		if (drag && grid) {
			const painted = Number.parseFloat(
				grid.style.getPropertyValue(`--c${drag.index}`),
			);
			if (Number.isFinite(painted)) {
				widths[drag.id] = painted;
				notifyWidths();
			}
		}
		resizing = false;
		drag = null;
	}

	function onResizeKeydown(event: KeyboardEvent, column: GridColumn) {
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			setColumnWidth(column.id, columnWidth(column) - GRID_COLUMN_STEP);
			return;
		}
		if (event.key === "ArrowRight") {
			event.preventDefault();
			setColumnWidth(column.id, columnWidth(column) + GRID_COLUMN_STEP);
		}
	}

	function onHeaderDoubleClick(event: MouseEvent, column: GridColumn) {
		if ((event.target as HTMLElement | null)?.closest("button")) return;
		const sample = grid?.querySelector("td") ?? grid;
		if (!sample) return;
		const context = document.createElement("canvas").getContext("2d");
		if (!context) return;
		context.font = getComputedStyle(sample).font;
		let widest = context.measureText(column.title).width;
		for (const row of rows) {
			const value = row.cells[column.name] ?? "";
			if (!value) continue;
			widest = Math.max(widest, context.measureText(value).width);
		}
		widths[column.id] = clampFitColumnWidth(widest + GRID_COLUMN_CHROME);
		notifyWidths();
	}

	function onRowKeydown(event: KeyboardEvent, row: GridRow) {
		if (!onSelectRow || !row.objectId) return;
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			onSelectRow(row.objectId);
		}
	}
</script>

<div class="h-full min-h-0 min-w-0">
	{#if loading}
		<div class="flex flex-col gap-1.5 p-3">
			{#each { length: 8 } as _, index (index)}
				<Skeleton class="h-7 w-full" />
			{/each}
		</div>
	{:else if columns.length === 0}
		<Empty.Root class="flex-1">
			<Empty.Header>
				<Empty.Title>Нет данных</Empty.Title>
				<Empty.Description>
					Представление не вернуло колонки и строки.
				</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{:else}
		<div
			{@attach (node) => {
				const updateHeight = () => {
					if (node.clientHeight > 0)
						viewportHeight = node.clientHeight;
				};
				updateHeight();
				if (typeof ResizeObserver === "undefined") return;
				const observer = new ResizeObserver(updateHeight);
				observer.observe(node);
				return () => observer.disconnect();
			}}
			onscroll={(event) => {
				const left = event.currentTarget.scrollLeft;
				const top = event.currentTarget.scrollTop;
				onScrollChange?.({ left, top });
				// Only trigger reactive window updates when crossing a row boundary.
				const prevTop = liveScrollTop ?? initialScroll?.top ?? 0;
				if (
					Math.floor(top / ROW_HEIGHT) !==
					Math.floor(prevTop / ROW_HEIGHT)
				) {
					liveScrollTop = top;
				}
			}}
			class={cn(
				"grid-scroll h-full min-h-0 min-w-0 overflow-auto",
				resizing && "select-none",
			)}
		>
			<table
				{@attach (node) => {
					grid = node;
					applyColumnVars(node);
					if (!scrollRestored && initialScroll) {
						scrollRestored = true;
						const scroller = node.parentElement;
						if (scroller) {
							scroller.scrollLeft = initialScroll.left;
							scroller.scrollTop = initialScroll.top;
						}
					}
					return () => {
						grid = null;
					};
				}}
				class="caption-bottom table-fixed border-separate border-spacing-0 text-xs"
				style:width="var(--grid-width)"
			>
				<colgroup>
					{#each columns as column, index (column.id)}
						<col style:width={`var(--c${index})`} />
					{/each}
				</colgroup>
				<Table.Header class="sticky top-0 z-10">
					<Table.Row class="hover:bg-transparent">
						{#each columns as column, index (column.id)}
							<Table.Head
								class={cn(
									"relative h-8 overflow-hidden border-b bg-muted pr-2.5 font-medium",
									cellAlignClass(column.align),
								)}
								title={column.title}
								ondblclick={(event) =>
									onHeaderDoubleClick(event, column)}
							>
								<span class="block truncate">
									{column.title}
								</span>
								<button
									type="button"
									aria-label="Ширина колонки {column.title}"
									class="absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none border-0 bg-transparent p-0 hover:bg-foreground/20"
									onpointerdown={(event) =>
										onResizePointerDown(
											event,
											column,
											index,
										)}
									onpointermove={onResizePointerMove}
									onpointerup={onResizePointerUp}
									onpointercancel={onResizePointerUp}
									onkeydown={(event) =>
										onResizeKeydown(event, column)}
								></button>
							</Table.Head>
						{/each}
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#if rows.length === 0 && !filtered}
						<tr data-slot="table-row" class="border-b">
							<td
								data-slot="table-cell"
								class="p-2 align-middle whitespace-nowrap text-muted-foreground"
								colspan={columns.length}
							>
								Строк нет
							</td>
						</tr>
					{:else if rows.length > 0}
						{#if topSpacerHeight > 0}
							<tr aria-hidden="true">
								<td
									colspan={columns.length}
									class="border-0 p-0"
									style:height="{topSpacerHeight}px"
								></td>
							</tr>
						{/if}
						{#each visibleRows as row (row.key)}
							{@const selectable = Boolean(
								onSelectRow && row.objectId,
							)}
							{@const isSelected = Boolean(
								row.objectId &&
									row.objectId === selectedObjectId,
							)}
							<tr
								data-slot="table-row"
								data-state={isSelected ? "selected" : undefined}
								aria-selected={selectable
									? isSelected
									: undefined}
								tabindex={selectable ? 0 : undefined}
								class={selectable
									? "h-8 cursor-pointer border-b hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring data-[state=selected]:bg-muted"
									: "h-8 border-b hover:bg-muted/50 data-[state=selected]:bg-muted"}
								onclick={() => {
									if (selectable && row.objectId)
										onSelectRow?.(row.objectId);
								}}
								onkeydown={(event) => onRowKeydown(event, row)}
							>
								{#each columns as column, colIndex (column.id)}
									{@const value =
										row.cells[column.name] ?? ""}
									<td
										data-slot="table-cell"
										title={value}
										class="h-8 max-w-none overflow-hidden truncate px-2 py-0 align-middle whitespace-nowrap tabular-nums {alignClasses[
											colIndex
										]}{column.isId
											? ' text-muted-foreground'
											: ''}"
									>
										{value}
									</td>
								{/each}
							</tr>
						{/each}
						{#if bottomSpacerHeight > 0}
							<tr aria-hidden="true">
								<td
									colspan={columns.length}
									class="border-0 p-0"
									style:height="{bottomSpacerHeight}px"
								></td>
							</tr>
						{/if}
					{/if}
				</Table.Body>
			</table>
			{#if rows.length === 0 && filtered}
				<div
					class="sticky left-0 flex w-full justify-center px-4 py-10"
				>
					<Empty.Root class="max-w-md border-0 p-0">
						<Empty.Header>
							<Empty.Title class="text-sm">
								Записей не найдено
							</Empty.Title>
							<Empty.Description class="text-xs">
								{#if filterScope === "server" && baseRowCount > 0}
									Сервер не вернул строк по заданным условиям.
									Измените фильтр или отберите среди уже
									загруженных записей.
								{:else}
									По заданным условиям отбора подходящих строк
									нет.
								{/if}
							</Empty.Description>
						</Empty.Header>
						<Empty.Content
							class="flex-row flex-wrap justify-center gap-2"
						>
							{#if onOpenFilter}
								<Button
									type="button"
									variant="outline"
									size="xs"
									onclick={onOpenFilter}
								>
									Изменить фильтр (Alt+3)
								</Button>
							{/if}
							{#if filterScope === "server" && baseRowCount > 0 && onSwitchToLocalFilter}
								<Button
									type="button"
									variant="secondary"
									size="xs"
									onclick={onSwitchToLocalFilter}
								>
									Искать в загруженных ({baseRowCount.toLocaleString(
										"ru-RU",
									)})
								</Button>
							{/if}
							{#if onResetFilter}
								<Button
									type="button"
									variant="ghost"
									size="xs"
									onclick={onResetFilter}
								>
									Сбросить
								</Button>
							{/if}
						</Empty.Content>
					</Empty.Root>
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.grid-scroll {
		scrollbar-gutter: stable;
		scrollbar-color: var(--border) var(--muted);
		scrollbar-width: auto;
	}

	.grid-scroll::-webkit-scrollbar {
		height: 12px;
		width: 12px;
	}

	.grid-scroll::-webkit-scrollbar-thumb {
		background: var(--border);
		border-radius: var(--radius);
	}

	.grid-scroll::-webkit-scrollbar-track {
		background: var(--muted);
	}
</style>
