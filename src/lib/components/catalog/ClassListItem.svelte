<script lang="ts">
	import PlusIcon from "@lucide/svelte/icons/plus";
	import StarIcon from "@lucide/svelte/icons/star";
	import type { ClassType } from "$lib/api/types";
	import { Button } from "$lib/components/ui/button";
	import { cn } from "$lib/utils";
	import { classLabel } from "./filter";

	let {
		item,
		selected = false,
		favorite = false,
		onSelect,
		onOpenInNewTab,
		onToggleFavorite,
	}: {
		item: ClassType;
		selected?: boolean;
		favorite?: boolean;
		onSelect: (id: string) => void;
		onOpenInNewTab?: (id: string) => void;
		onToggleFavorite: (id: string) => void;
	} = $props();

	let label = $derived(classLabel(item));
	let favoriteLabel = $derived(
		favorite ? `Убрать «${label}» из избранного` : `Добавить «${label}» в избранное`,
	);
	let newTabLabel = $derived(`Открыть «${label}» в новой вкладке`);

	function onItemClick(event: MouseEvent) {
		if (onOpenInNewTab && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			onOpenInNewTab(item.id);
			return;
		}
		onSelect(item.id);
	}

	function onItemMouseDown(event: MouseEvent) {
		if (onOpenInNewTab && event.button === 1) {
			event.preventDefault();
		}
	}

	function onItemAuxClick(event: MouseEvent) {
		if (onOpenInNewTab && event.button === 1) {
			event.preventDefault();
			onOpenInNewTab(item.id);
		}
	}
</script>

<div class="group flex min-w-0 items-center">
	<Button
		variant={selected ? "secondary" : "ghost"}
		size="sm"
		class="h-6 min-w-0 flex-1 justify-start gap-1.5 overflow-hidden px-1.5 text-xs font-normal"
		title="{label} ({item.id})"
		aria-current={selected ? "true" : undefined}
		onclick={onItemClick}
		onmousedown={onItemMouseDown}
		onauxclick={onItemAuxClick}
	>
		<span class="min-w-0 flex-1 truncate text-left">{label}</span>
		{#if item.id !== label}
			<span class="shrink-0 text-muted-foreground">{item.id}</span>
		{/if}
	</Button>
	{#if onOpenInNewTab}
		<Button
			variant="ghost"
			size="icon-xs"
			class="shrink-0 text-muted-foreground opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-foreground focus-visible:opacity-100 motion-reduce:transition-none"
			aria-label={newTabLabel}
			title="Открыть в новой вкладке (Ctrl+клик)"
			onclick={() => onOpenInNewTab(item.id)}
		>
			<PlusIcon class="size-3" aria-hidden="true" />
		</Button>
	{/if}
	<Button
		variant="ghost"
		size="icon-xs"
		class={cn("shrink-0 text-muted-foreground", favorite && "text-foreground")}
		aria-pressed={favorite}
		aria-label={favoriteLabel}
		title={favoriteLabel}
		onclick={() => onToggleFavorite(item.id)}
	>
		<StarIcon class={cn("size-3", favorite && "fill-current")} />
	</Button>
</div>
