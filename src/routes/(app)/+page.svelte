<script lang="ts">
	import * as Alert from "$lib/components/ui/alert";
	import CatalogSidebar from "$lib/components/catalog/CatalogSidebar.svelte";
	import ClassWorkspace from "$lib/components/views/ClassWorkspace.svelte";
	import WorkspaceTabBar from "$lib/components/views/WorkspaceTabBar.svelte";
	import { classLabel } from "$lib/components/catalog/filter";
	import { guideGroups, guidesAbs, loadCatalog, typesAbs } from "$lib/stores/catalog";
	import { recentClassIds } from "$lib/stores/catalogPins";
	import { session } from "$lib/stores/session";
	import {
		activateTab,
		activeWorkspaceTab,
		closeTab,
		createTab,
		ensureInitialTab,
		openClassInNewTab,
		openClassInTab,
		syncTabsSession,
		workspaceTabs,
	} from "$lib/stores/workspaceTabs";

	let query = $state("");
	let loading = $state(true);
	let loadError = $state("");

	let catalogById = $derived(
		new Map([...$typesAbs, ...$guidesAbs].map((item) => [item.id, item])),
	);
	let activeTab = $derived($activeWorkspaceTab);
	let selectedId = $derived(activeTab?.classId ?? null);

	$effect(() => {
		const current = $session;
		if (!current) {
			syncTabsSession(null);
			return;
		}

		ensureInitialTab(current.sessionId);

		let cancelled = false;
		loading = true;
		loadError = "";

		loadCatalog(current.sessionId)
			.catch(() => {
				if (!cancelled) loadError = "Не удалось загрузить типы и справочники";
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});

		return () => {
			cancelled = true;
		};
	});

	function resolveTitle(id: string): string {
		const found = catalogById.get(id);
		return found ? classLabel(found) : id;
	}

	function handleSelectClass(id: string) {
		const current = $session;
		if (!current) return;
		recentClassIds.remember(id);
		const title = resolveTitle(id);
		const target = activeTab;
		if (!target) {
			openClassInNewTab(current.sessionId, id, title);
			return;
		}
		void openClassInTab(current.sessionId, target.id, id, title);
	}

	function handleOpenInNewTab(id: string) {
		const current = $session;
		if (!current) return;
		openClassInNewTab(current.sessionId, id, resolveTitle(id));
	}

	function handleCreateTab() {
		const current = $session;
		if (!current) return;
		createTab({ sessionId: current.sessionId, activate: true });
	}

	function onWindowKeydown(event: KeyboardEvent) {
		if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		if (event.code === "KeyT") {
			event.preventDefault();
			handleCreateTab();
			return;
		}
		if (event.code === "KeyW" && activeTab) {
			event.preventDefault();
			closeTab(activeTab.id);
		}
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

<svelte:head>
	<title>{activeTab?.classId ? `${activeTab.title} — Каталог` : "Каталог"}</title>
</svelte:head>

<div class="flex h-svh overflow-hidden">
	<CatalogSidebar
		types={$typesAbs}
		guides={$guidesAbs}
		groups={$guideGroups}
		bind:query
		{selectedId}
		{loading}
		onSelect={handleSelectClass}
		onOpenInNewTab={handleOpenInNewTab}
	/>
	<main class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
		<WorkspaceTabBar
			tabs={$workspaceTabs.tabs}
			activeTabId={$workspaceTabs.activeTabId}
			onSelect={activateTab}
			onCreate={handleCreateTab}
			onClose={closeTab}
		/>
		{#if loadError}
			<div class="p-4">
				<Alert.Root variant="destructive">
					<Alert.Title>Каталог недоступен</Alert.Title>
					<Alert.Description>{loadError}</Alert.Description>
				</Alert.Root>
			</div>
		{/if}
		{#if activeTab?.classId}
			{#key activeTab.id}
				<ClassWorkspace tab={activeTab} />
			{/key}
		{/if}
	</main>
</div>
