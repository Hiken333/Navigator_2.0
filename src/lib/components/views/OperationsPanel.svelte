<script lang="ts">
	import CheckIcon from "@lucide/svelte/icons/check";
	import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
	import PlayIcon from "@lucide/svelte/icons/play";
	import SquareIcon from "@lucide/svelte/icons/square";
	import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
	import * as Alert from "$lib/components/ui/alert";
	import { Badge } from "$lib/components/ui/badge";
	import { Button } from "$lib/components/ui/button";
	import { Checkbox } from "$lib/components/ui/checkbox";
	import * as Collapsible from "$lib/components/ui/collapsible";
	import * as Empty from "$lib/components/ui/empty";
	import * as Field from "$lib/components/ui/field";
	import { Input } from "$lib/components/ui/input";
	import { Label } from "$lib/components/ui/label";
	import { ScrollArea } from "$lib/components/ui/scroll-area";
	import { Separator } from "$lib/components/ui/separator";
	import { Skeleton } from "$lib/components/ui/skeleton";
	import { Spinner } from "$lib/components/ui/spinner";
	import type { TabOperationsState } from "$lib/stores/workspaceTabs";
	import { cn } from "$lib/utils";
	import {
		controlLabel,
		filterMethods,
		methodLabel,
		methodTypeLabel,
		orderedControls,
	} from "./methods";
	import type { models } from "as2mca-api";

	let {
		threadId,
		selectedRowObjectId,
		operations,
		onSelectMethod,
		onBeginMethod,
		onValidateMethod,
		onExecuteMethod,
		onEndMethod,
		onUpdateControl,
	}: {
		threadId: number;
		selectedRowObjectId: string | null;
		operations: TabOperationsState;
		onSelectMethod: (methodId: string) => void;
		onBeginMethod: (methodId: string, options: { lockObject: boolean }) => void;
		onValidateMethod: (states: models.ControlState[]) => void;
		onExecuteMethod: (states: models.ControlState[]) => void;
		onEndMethod: () => void;
		onUpdateControl: (controlId: string, value: string) => void;
	} = $props();

	let search = $state("");
	let lockSelectedObject = $state(false);
	let metaOpen = $state(false);

	let visibleMethods = $derived(filterMethods(operations.methods, search));
	let selectedMethod = $derived(
		operations.methods.find((item) => item.id === operations.selectedMethodId) ?? null,
	);
	let isActiveSelected = $derived(
		Boolean(selectedMethod && operations.activeMethodId === selectedMethod.id),
	);
	let isAnotherActive = $derived(
		Boolean(
			operations.activeMethodId &&
				selectedMethod &&
				operations.activeMethodId !== selectedMethod.id,
		),
	);
	let stateByControlId = $derived(
		new Map(operations.controlsStates.map((item) => [item.id, item.value ?? ""])),
	);
	let sortedControls = $derived(
		operations.metadata ? orderedControls(operations.metadata.controls) : [],
	);
	let unmappedStates = $derived.by(() => {
		const mappedIds = new Set(sortedControls.map((control) => control.id));
		return operations.controlsStates.filter((item) => !mappedIds.has(item.id));
	});
</script>

<div class="flex min-h-0 min-w-0 flex-1 overflow-hidden">
	<aside class="flex min-h-0 w-72 shrink-0 flex-col gap-2 border-r p-3">
		<Input
			bind:value={search}
			placeholder="Найти операцию"
			autocomplete="off"
			class="h-7 px-2 text-xs"
		/>
		<ScrollArea type="auto" class="h-0 min-h-0 flex-1">
			{#if operations.methodsLoading}
				<div class="flex flex-col gap-1.5 pr-2">
					{#each { length: 7 } as _, index (index)}
						<Skeleton class="h-9 w-full" />
					{/each}
				</div>
			{:else if operations.methodsError}
				<Alert.Root variant="destructive" class="mr-2">
					<Alert.Title class="text-xs">Операции недоступны</Alert.Title>
					<Alert.Description class="text-xs">{operations.methodsError}</Alert.Description>
				</Alert.Root>
			{:else if visibleMethods.length === 0}
				<Empty.Root class="gap-1 border-0 p-2">
					<Empty.Header>
						<Empty.Title class="text-sm">Нет операций</Empty.Title>
						<Empty.Description class="text-xs">
							{search.trim()
								? "По запросу ничего не найдено."
								: "У класса нет доступных операций."}
						</Empty.Description>
					</Empty.Header>
				</Empty.Root>
			{:else}
				<ul class="flex flex-col gap-0.5 pr-2">
					{#each visibleMethods as method (method.id)}
						{@const selected = method.id === operations.selectedMethodId}
						{@const active = method.id === operations.activeMethodId}
						<li>
							<Button
								type="button"
								variant={selected ? "secondary" : "ghost"}
								size="sm"
								class="h-auto w-full flex-col items-start gap-0.5 px-2 py-1.5 text-left"
								aria-current={selected ? "true" : undefined}
								onclick={() => onSelectMethod(method.id)}
							>
								<span class="flex w-full min-w-0 items-center gap-1.5">
									<span class="min-w-0 flex-1 truncate text-xs font-medium">
										{methodLabel(method)}
									</span>
									{#if active}
										<Badge variant="default" class="h-4 px-1 text-[10px]">Открыта</Badge>
									{/if}
								</span>
								<span class="flex w-full min-w-0 items-center justify-between gap-2 text-[11px] text-muted-foreground">
									<span class="truncate font-mono">{method.shortName}</span>
									<Badge variant="outline" class="h-4 shrink-0 px-1 text-[10px] font-normal">
										{methodTypeLabel(method.type)}
									</Badge>
								</span>
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</ScrollArea>
	</aside>

	<div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
		{#if !selectedMethod}
			<Empty.Root class="flex-1">
				<Empty.Header>
					<Empty.Title class="text-sm">Операция не выбрана</Empty.Title>
					<Empty.Description class="text-xs">
						Выберите операцию слева. Выполнение идёт в потоке #{threadId} независимо от других вкладок.
					</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{:else}
			<div class="flex items-start justify-between gap-3 border-b px-4 py-3">
				<div class="flex min-w-0 flex-col gap-1">
					<div class="flex min-w-0 flex-wrap items-center gap-2">
						<h2 class="truncate text-sm font-medium">{methodLabel(selectedMethod)}</h2>
						<Badge variant="outline" class="text-[11px]">
							{methodTypeLabel(selectedMethod.type)}
						</Badge>
						{#if operations.activeFrameId && isActiveSelected}
							<Badge variant="secondary" class="font-mono text-[11px]">
								Frame: {operations.activeFrameId}
							</Badge>
						{/if}
					</div>
					<div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
						<span class="font-mono">{selectedMethod.shortName}</span>
						{#if selectedRowObjectId}
							<Badge variant="secondary" class="font-mono text-[11px]">
								Объект ID: {selectedRowObjectId}
							</Badge>
						{/if}
						{#if operations.lockedObjectId}
							<Badge variant="outline" class="font-mono text-[11px]">
								Блокировка: {operations.lockedObjectId}
							</Badge>
						{/if}
					</div>
				</div>

				<div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
					{#if !isActiveSelected}
						{#if selectedRowObjectId}
							<div class="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs">
								<Checkbox id="lock-object-{threadId}" bind:checked={lockSelectedObject} />
								<Label for="lock-object-{threadId}" class="cursor-pointer text-xs font-normal">
									Блокировать объект
								</Label>
							</div>
						{/if}
						<Button
							type="button"
							size="sm"
							disabled={operations.running}
							onclick={() =>
								onBeginMethod(selectedMethod.id, {
									lockObject: Boolean(selectedRowObjectId && lockSelectedObject),
								})}
						>
							{#if operations.running}
								<Spinner data-icon="inline-start" />
							{:else}
								<PlayIcon data-icon="inline-start" />
							{/if}
							Запустить
						</Button>
					{:else}
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={operations.running}
							onclick={() => onValidateMethod(operations.controlsStates)}
						>
							<ShieldCheckIcon data-icon="inline-start" />
							Проверить
						</Button>
						<Button
							type="button"
							size="sm"
							disabled={operations.running}
							onclick={() => onExecuteMethod(operations.controlsStates)}
						>
							{#if operations.running}
								<Spinner data-icon="inline-start" />
							{:else}
								<CheckIcon data-icon="inline-start" />
							{/if}
							Выполнить
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={operations.running}
							onclick={onEndMethod}
						>
							<SquareIcon data-icon="inline-start" />
							Закрыть форму
						</Button>
					{/if}
				</div>
			</div>

			<ScrollArea type="auto" class="h-0 min-h-0 flex-1">
				<div class="flex flex-col gap-4 p-4">
					{#if isAnotherActive}
						<Alert.Root>
							<Alert.Title class="text-xs">В этой вкладке уже открыта другая операция</Alert.Title>
							<Alert.Description class="text-xs">
								Запуск новой операции автоматически закроет предыдущую форму в потоке #{threadId}.
							</Alert.Description>
						</Alert.Root>
					{/if}

					{#if operations.runError}
						<Alert.Root variant="destructive">
							<Alert.Title class="text-xs">Ошибка операции</Alert.Title>
							<Alert.Description class="text-xs">{operations.runError}</Alert.Description>
						</Alert.Root>
					{/if}

					{#if operations.lastResult}
						<Alert.Root>
							<Alert.Title class="text-xs">Операция выполнена</Alert.Title>
							<Alert.Description class="font-mono text-xs">
								{operations.lastResult.value || "Готово"}
							</Alert.Description>
						</Alert.Root>
					{/if}

					{#if operations.metadataLoading}
						<div class="flex flex-col gap-2">
							{#each { length: 4 } as _, index (index)}
								<Skeleton class="h-9 w-full max-w-lg" />
							{/each}
						</div>
					{:else if operations.metadataError}
						<Alert.Root variant="destructive">
							<Alert.Title class="text-xs">Не удалось загрузить описание</Alert.Title>
							<Alert.Description class="text-xs">{operations.metadataError}</Alert.Description>
						</Alert.Root>
					{:else if isActiveSelected}
						{#if sortedControls.length === 0 && unmappedStates.length === 0}
							<p class="text-xs text-muted-foreground">
								Форма не содержит полей ввода. Нажмите «Выполнить» или «Закрыть форму».
							</p>
						{:else}
							<Field.FieldGroup class="max-w-xl gap-3">
								{#each sortedControls as control (control.id)}
									{@const inputId = `op-${threadId}-${control.id}`}
									{@const value = stateByControlId.get(control.id) ?? ""}
									<Field.Field>
										<Field.FieldLabel for={inputId} class="text-xs">
											{controlLabel(control)}
											{#if control.validateName}
												<span class="font-mono text-[11px] font-normal text-muted-foreground">
													({control.validateName})
												</span>
											{/if}
										</Field.FieldLabel>
										<Input
											id={inputId}
											{value}
											disabled={operations.running}
											autocomplete="off"
											class="h-8 text-xs"
											oninput={(event) => onUpdateControl(control.id, event.currentTarget.value)}
										/>
									</Field.Field>
								{/each}
								{#each unmappedStates as state (state.id)}
									{@const inputId = `op-raw-${threadId}-${state.id}`}
									<Field.Field>
										<Field.FieldLabel for={inputId} class="font-mono text-xs">
											{state.id}
										</Field.FieldLabel>
										<Input
											id={inputId}
											value={state.value ?? ""}
											disabled={operations.running}
											autocomplete="off"
											class="h-8 text-xs"
											oninput={(event) => onUpdateControl(state.id, event.currentTarget.value)}
										/>
									</Field.Field>
								{/each}
							</Field.FieldGroup>
						{/if}
					{/if}

					{#if operations.debugText}
						<div class="flex flex-col gap-1.5">
							<p class="text-xs font-medium text-muted-foreground">Журнал отладки</p>
							<pre class="max-h-40 overflow-auto rounded-md border bg-muted/50 p-2 font-mono text-[11px]">{operations.debugText}</pre>
						</div>
					{/if}

					{#if operations.metadata}
						<Separator />
						<Collapsible.Root bind:open={metaOpen}>
							<Collapsible.Trigger>
								{#snippet child({ props })}
									<Button
										type="button"
										variant="ghost"
										size="xs"
										class="w-full max-w-xl justify-between px-1 text-xs text-muted-foreground hover:text-foreground"
										{...props}
									>
										<span>
											Описание: параметры ({operations.metadata?.parameters.length ?? 0}),
											переменные ({operations.metadata?.variables.length ?? 0}),
											элементы ({operations.metadata?.controls.length ?? 0})
										</span>
										<ChevronDownIcon
											class={cn(
												"transition-transform duration-150 motion-reduce:transition-none",
												metaOpen && "rotate-180",
											)}
										/>
									</Button>
								{/snippet}
							</Collapsible.Trigger>
							<Collapsible.Content class="flex max-w-xl flex-col gap-3 pt-2 text-xs">
								{#if operations.metadata.parameters.length > 0}
									<div class="flex flex-col gap-1">
										<p class="font-medium">Параметры</p>
										<ul class="flex flex-col gap-1 text-muted-foreground">
											{#each operations.metadata.parameters as param (`${param.position}:${param.shortName}`)}
												<li class="flex items-center justify-between gap-2 font-mono text-[11px]">
													<span class="truncate">{param.shortName}</span>
													<span>{param.classId}</span>
												</li>
											{/each}
										</ul>
									</div>
								{/if}
								{#if operations.metadata.variables.length > 0}
									<div class="flex flex-col gap-1">
										<p class="font-medium">Переменные</p>
										<ul class="flex flex-col gap-1 text-muted-foreground">
											{#each operations.metadata.variables as variable (`${variable.position}:${variable.shortName}`)}
												<li class="flex items-center justify-between gap-2 font-mono text-[11px]">
													<span class="truncate">{variable.shortName}</span>
													<span>{variable.classId}</span>
												</li>
											{/each}
										</ul>
									</div>
								{/if}
								{#if operations.metadata.clientScript}
									<div class="flex flex-col gap-1">
										<p class="font-medium">Клиентский скрипт</p>
										<pre class="max-h-48 overflow-auto rounded-md border bg-muted/50 p-2 font-mono text-[11px]">{operations.metadata.clientScript}</pre>
									</div>
								{/if}
							</Collapsible.Content>
						</Collapsible.Root>
					{/if}
				</div>
			</ScrollArea>
		{/if}
	</div>
</div>
