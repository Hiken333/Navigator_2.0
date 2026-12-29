<script lang="ts">
	import PlusIcon from "@lucide/svelte/icons/plus";
	import XIcon from "@lucide/svelte/icons/x";
	import { Button } from "$lib/components/ui/button";
	import { Spinner } from "$lib/components/ui/spinner";
	import type { WorkspaceTabState } from "$lib/stores/workspaceTabs";
	import { cn } from "$lib/utils";

	let {
		tabs,
		activeTabId,
		onSelect,
		onCreate,
		onClose,
	}: {
		tabs: WorkspaceTabState[];
		activeTabId: string | null;
		onSelect: (tabId: string) => void;
		onCreate: () => void;
		onClose: (tabId: string) => void;
	} = $props();

	let tablist: HTMLDivElement | null = null;

	function tabTooltip(tab: WorkspaceTabState): string {
		const parts = [tab.title];
		if (tab.classId && tab.classId !== tab.title) parts.push(`(${tab.classId})`);
		parts.push(`— поток #${tab.threadId}`);
		if (tab.workerStatus === "error") parts.push("(ошибка потока)");
		return parts.join(" ");
	}

	function focusTabButton(tabId: string) {
		const button = tablist?.querySelector<HTMLButtonElement>(`[data-tab-id="${tabId}"]`);
		button?.focus();
	}

	function onTablistKeydown(event: KeyboardEvent) {
		if (tabs.length === 0) return;
		const currentIndex = tabs.findIndex((tab) => tab.id === activeTabId);
		let nextIndex = -1;

		if (event.key === "ArrowRight") {
			nextIndex = (currentIndex + 1 + tabs.length) % tabs.length;
		} else if (event.key === "ArrowLeft") {
			nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
		} else if (event.key === "Home") {
			nextIndex = 0;
		} else if (event.key === "End") {
			nextIndex = tabs.length - 1;
		}

		if (nextIndex === -1) return;
		event.preventDefault();
		const target = tabs[nextIndex];
		if (!target) return;
		onSelect(target.id);
		focusTabButton(target.id);
	}

	function onTabMouseDown(event: MouseEvent) {
		// Prevent browser autoscroll glyph when middle-clicking to close a tab.
		if (event.button === 1) {
			event.preventDefault();
		}
	}

	function onTabAuxClick(event: MouseEvent, tabId: string) {
		if (event.button !== 1) return;
		event.preventDefault();
		onClose(tabId);
	}
</script>

<div class="flex h-9 shrink-0 items-end border-b border-border bg-muted/40 px-2 pt-1">
	<div class="flex min-w-0 flex-1 items-end gap-1">
		<div
			bind:this={tablist}
			role="tablist"
			aria-label="Открытые вкладки"
			tabindex="-1"
			class="tab-strip -mb-px flex min-w-0 items-end gap-1 overflow-x-auto overflow-y-hidden"
			onkeydown={onTablistKeydown}
		>
		{#each tabs as tab (tab.id)}
			{@const active = tab.id === activeTabId}
			{@const busy = tab.activeTaskCount > 0}
			{@const hasError = tab.workerStatus === "error"}
			<div
				role="presentation"
				class={cn(
					"group flex h-8 max-w-56 min-w-28 shrink-0 items-center gap-0.5 rounded-t-md border pr-1 transition-colors duration-150 motion-reduce:transition-none",
					active
						? "border-border border-b-background bg-background text-foreground"
						: "border-transparent border-b-border bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
				)}
				onmousedown={onTabMouseDown}
				onauxclick={(event) => onTabAuxClick(event, tab.id)}
			>
				<button
					type="button"
					role="tab"
					data-tab-id={tab.id}
					aria-selected={active}
					tabindex={active ? 0 : -1}
					title={tabTooltip(tab)}
					class="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-tl-md px-2 text-left text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
					onclick={() => onSelect(tab.id)}
				>
					{#if busy}
						<Spinner class="size-3 shrink-0" aria-hidden="true" />
					{:else if hasError}
						<span class="size-1.5 shrink-0 rounded-full bg-destructive" aria-hidden="true"></span>
					{/if}
					<span class="min-w-0 flex-1 truncate">{tab.title}</span>
				</button>
				<Button
					type="button"
					variant="ghost"
					size="icon-xs"
					aria-label="Закрыть вкладку «{tab.title}»"
					title="Закрыть вкладку (Alt+W)"
					class={cn(
						"size-5 shrink-0 text-muted-foreground hover:bg-accent hover:text-foreground",
						!active && "opacity-60 group-hover:opacity-100 group-focus-within:opacity-100",
					)}
					onclick={() => onClose(tab.id)}
				>
					<XIcon class="size-3" aria-hidden="true" />
				</Button>
			</div>
		{/each}
		</div>

		<div class="flex shrink-0 items-center pb-1">
			<Button
				type="button"
				variant="ghost"
				size="icon-xs"
				aria-label="Новая вкладка"
				title="Новая вкладка (Alt+T)"
				class="size-7 text-muted-foreground hover:text-foreground"
				onclick={onCreate}
			>
				<PlusIcon aria-hidden="true" />
			</Button>
		</div>
	</div>
</div>

<style>
	.tab-strip {
		scrollbar-width: none;
	}

	.tab-strip::-webkit-scrollbar {
		display: none;
	}
</style>
