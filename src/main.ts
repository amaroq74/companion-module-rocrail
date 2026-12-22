import { InstanceBase, InstanceStatus, type SomeCompanionConfigField } from '@companion-module/base'

export const UpgradeScripts = []

export default class RocrailInstance extends InstanceBase {
	async init(): Promise<void> {
		this.updateStatus(InstanceStatus.Disconnected)
	}

	async destroy(): Promise<void> {}

	async configUpdated(): Promise<void> {}

	getConfigFields(): SomeCompanionConfigField[] {
		return []
	}
}
