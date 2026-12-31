<script lang="ts">
    import { onMount, onDestroy } from 'svelte';
    import { TextInput } from 'carbon-components-svelte';
    import type { Directory } from '../../../../engine/SettingsManager';
    import { GlobalSettings } from '../../stores/Settings.svelte';
    import SettingItem from './SettingItem.svelte';

    import { PickDirectory } from '../../../../engine/platform/FileSystemProvider';

    export let setting: Directory;
    let value: string = setting.Value;

    onMount(() => {
        setting.Subscribe(OnValueChanged);
    });
    onDestroy(() => {
        setting.Unsubscribe(OnValueChanged);
    });

    function OnValueChanged(newValue: string) {
        value = newValue;
    }

    async function SelectFolder() {
        const directory = await PickDirectory(value ?? undefined);
        if (directory) {
            setting.Value = directory;
        }
    }
</script>

<SettingItem
    labelText={GlobalSettings.Locale[setting.Label]()}
    helperText={GlobalSettings.Locale[setting.Description]()}
>
    <TextInput
        style="cursor: pointer;"
        readonly
        {value}
        on:click={SelectFolder}
    />
</SettingItem>
