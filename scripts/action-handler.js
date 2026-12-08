/* eslint-disable no-undef */
// System Module Imports
import { ACTION_TYPE, GROUP, ICON } from './constants.js'
import { Utils } from './utils.js'

export let ActionHandler = null

// eslint-disable-next-line no-undef
Hooks.once('tokenActionHudCoreApiReady', async (coreModule) => {
	/**
	 * Extends Token Action HUD Core's ActionHandler class and builds system-defined actions for the HUD
	 */
	ActionHandler = class ActionHandler extends coreModule.api.ActionHandler {
		// Initialize actor and token variables
		actors = null
		actorId = null
		actorType = null
		tokenId = null

		// Initialize items variable
		items = null

		// Initialize groupIds variables
		groupIds = null
		activationGroupIds = null
		effectGroupIds = null
		inventoryGroupIds = null
		spellGroupIds = null

		// Initialize action variables
		featureActions = null
		inventoryActions = null
		spellActions = null

		/**
		 * Build system actions
		 * Called by Token Action HUD Core
		 * @override
		 * @param {array} groupIds
		 */
		async buildSystemActions(groupIds) {
			// Set actor and token variables
			this.actors = !this.actor ? this.#getActors() : [this.actor]
			this.actorType = this.actor?.type

			// Exit if actor is not a known type
			const knownActors = ['Player', 'NPC', 'Light']
			if (this.actorType && !knownActors.includes(this.actorType)) return

			// Settings
			this.wandScrollIcon = Utils.getSetting('wandScrollIcon')
			this.hideLantern = Utils.getSetting('hideLantern')
			this.showAttackRanges = Utils.getSetting('showAttackRanges')
			this.showSpellRanges = Utils.getSetting('showSpellRanges')
			this.hideLost = Utils.getSetting('hideLost')

			// Set items variable
			if (this.actor) {
				let items = Array.from(this.actor?.items)
				items = coreModule.api.Utils.sortItemsByName(items)
				this.items = items
			}

			// Set settings variables
			this.abbreviateSkills = Utils.getSetting('abbreviateSkills')
			this.addAuxiliaryActions = Utils.getSetting('addAuxiliaryActions')
			this.addDamageAndCritical = Utils.getSetting('addDamageAndCritical')
			this.addStowedItems = Utils.getSetting('addStowedItems')
			this.addUnequippedItems = Utils.getSetting('addUnequippedItems')
			this.calculateAttackPenalty = Utils.getSetting(
				'calculateAttackPenalty'
			)
			this.colorSkills = Utils.getSetting('colorSkills')
			this.showAttackImages = Utils.getSetting('showAttackImages')
			this.showAttackNames = Utils.getSetting('showAttackNames')
			this.splitAttacks = Utils.getSetting('splitAttacks')

			// Set group variables
			this.groupIds = groupIds

			if (this.actorType === 'Player') {
				await this.#buildCharacterActions()
			} else if (this.actorType === 'NPC') {
				await this.#buildNpcActions()
				// } else if (this.actorType === 'Light') {
				//     this.#buildLightActions()
			} else if (!this.actor) {
				await this.#buildGroupActions()
			}
		}

		/**
		 * Build character actions
		 * @private
		 */
		async #buildCharacterActions() {
			await this.#settle([
				this.#buildAbilities(),
				this.#buildSpells(),
				this.#buildClassAbilities(),
				this.#buildAttacks(),
				this.#buildInventory(),
				this.#buildTalents(),
				this.#buildLight()
			])
		}

		/**
		 * Build NPC actions
		 * @private
		 */
		async #buildNpcActions() {
			await this.#settle([
				this.#buildNPCAttacks(),
				this.#buildNPCSpells(),
				this.#buildNPCFeatures(),
				this.#buildAbilities()
			])
		}

		/**
		 * Build group actions
		 * @private
		 */
		async #buildGroupActions() {
			await this.#settle([this.#buildAbilities()])
		}

		/**
		 * Wait for every section, so that one broken item does not take down the whole HUD
		 * @private
		 */
		async #settle(sections) {
			const results = await Promise.allSettled(sections)
			for (const result of results) {
				if (result.status === 'rejected') {
					console.error('Token Action HUD Shadowdark |', result.reason)
				}
			}
		}

		#getActors() {
			const allowedTypes = ['Player', 'NPC']
			const actors = canvas.tokens.controlled.map((token) => token.actor)
			if (actors.every((actor) => allowedTypes.includes(actor?.type))) {
				return actors
			}
		}

		/**
		 * Build attacks
		 */
		async #buildAttacks() {
			// Get attacks
			const attacks = this.actor?.itemTypes.Weapon.filter(
				(attack) => !attack.system.stashed
			)
			// Exit if no attacks exist
			if (!attacks || attacks?.length === 0) return

			const meleeAttackActions = []
			const rangedAttackActions = []

			// Sort attacks by type
			for (const attack of attacks) {
				// handle versatile weapons
				const hands = []
				if (attack.system.damage.oneHanded) hands.push('1h')
				if (attack.system.damage.twoHanded) hands.push('2h')
				if (hands.length === 0) hands.push(attack.system.handedness)

				for (const handedness of hands) {
					const name = attack.system.isVersatile
						? `${attack.name} ${handedness.toUpperCase()}`
						: attack.name

					if (attack.system.type === 'melee') {
						meleeAttackActions.push(
							await this.#getAttackAction(attack, name, handedness, 'melee')
						)
						// Duplicate melee weapons that can be thrown
						if (attack.system.isThrown) {
							rangedAttackActions.push(
								await this.#getAttackAction(attack, name, handedness, 'ranged')
							)
						}
					} else if (attack.system.type === 'ranged') {
						rangedAttackActions.push(
							await this.#getAttackAction(attack, name, handedness, 'ranged')
						)
					}
				}
			}

			if (meleeAttackActions.length > 0) {
				const meleeGroupData = {
					id: 'melee',
					name: coreModule.api.Utils.i18n(ACTION_TYPE.melee),
					type: 'system-derived'
				}
				this.addGroup(meleeGroupData, GROUP.attacks)
				this.addActions(meleeAttackActions, meleeGroupData)
			}
			if (rangedAttackActions.length > 0) {
				const rangedGroupData = {
					id: 'ranged',
					name: coreModule.api.Utils.i18n(ACTION_TYPE.ranged),
					type: 'system-derived'
				}
				this.addGroup(rangedGroupData, GROUP.attacks)
				this.addActions(rangedAttackActions, rangedGroupData)
			}
		}

		async #getAttackAction(weapon, name, handedness, attackType) {
			const config = {
				actorUuid: this.actor.uuid,
				itemUuid: weapon.uuid,
				attack: { handedness, type: attackType }
			}
			const bonus = await this.#getRollBonus('attack', config)
			const label = game.i18n.localize(
				`SHADOWDARK.item.effect.predefined_effect.${attackType}AttackBonus`
			)

			return new Action(weapon, 'attack', {
				name,
				range: this.showAttackRanges
					? (attackType === 'melee' ? 'close' : weapon.system.range)
					: undefined,
				handedness,
				attackType,
				info1: bonus ? { text: bonus, title: `${label}: ${bonus}` } : null
			})
		}

		/**
		 * Ask the system which bonus a roll would use, so talents and effects are included
		 * @private
		 * @param {string} type   'attack' or 'spell'
		 * @param {object} config Roll config passed to the system's generator
		 * @returns {string}      e.g. '+3', or '' if it could not be calculated
		 */
		async #getRollBonus(type, config) {
			try {
				await this.actor.system.rollConfigGenerators[type](config)
				if (!config.mainRoll) return ''
				return String(config.mainRoll.bonus ?? '').replace(/\s+/g, '') || '+0'
			} catch (error) {
				console.warn('Token Action HUD Shadowdark |', error)
				return ''
			}
		}

		/**
		 * Build abilities
		 */
		async #buildAbilities() {
			const actionType = 'ability'
			const abilities = CONFIG.SHADOWDARK.ABILITY_KEYS

			const abilityActions = await Promise.all(
				abilities.map(async (ability) => {
					const name = coreModule.api.Utils.i18n(CONFIG.SHADOWDARK.ABILITIES_LONG[ability])
					const mod = this.actor?.system.abilities[ability].mod
					return {
						id: `${actionType}-${ability}`,
						name: (this.abbreviateSkills)
							? coreModule.api.Utils.capitalize(ability)
							: name,
						info1: (this.actor)
							? {
								text: coreModule.api.Utils.getModifier(mod),
								title: `${game.i18n.localize('SHADOWDARK.class-ability.ability.check')}: ${coreModule.api.Utils.getModifier(mod)}`
							}
							: null,
						system: { actionType, actionId: ability }
					}
				})
			)
			this.addActions(abilityActions, GROUP.abilities)
		}

		/**
		 * Build spells
		 */
		async #buildSpells() {
			const spells = this.actor?.itemTypes.Spell ?? []

			const activeTiers = [
				...new Set(spells.map((item) => item.system.tier))
			].sort((a, b) => a - b)

			for (const tier of activeTiers) {
				const tierGroupData = {
					id: `tier${tier}`,
					name: `${coreModule.api.Utils.i18n(ACTION_TYPE.tier)} ${tier}`,
					type: 'system-derived'
				}

				const activeSpells = spells.filter(
					(spell) => spell.system.tier === tier && !(this.hideLost && spell.system.lost)
				)
				const spellActions = []
				for (const spell of activeSpells) {
					const ability = await this.#getSpellAbility(spell)
					const bonus = ability
						? await this.#getRollBonus('spell', {
							itemUuid: spell.uuid,
							cast: { spellUuid: spell.uuid, ability }
						})
						: ''
					spellActions.push(new Action(spell, 'spell', {
						info1: this.#getSpellBonusInfo(bonus),
						range: this.showSpellRanges ? spell.system.range : undefined,
						cssClass: spell.system.lost ? 'tah-shadowdark-lost' : '',
						spellUuid: spell.uuid
					}))
				}
				this.addGroup(tierGroupData, GROUP.spells)
				this.addActions(spellActions, tierGroupData)
			}

			await this.#buildItemSpells('Wand', 'spells_wands', ACTION_TYPE.wand, 'wand')
			await this.#buildItemSpells('Scroll', 'spells_scrolls', ACTION_TYPE.scroll, 'scroll')
		}

		/**
		 * Build spells cast from wands and scrolls
		 * @private
		 */
		async #buildItemSpells(itemType, groupId, groupName, iconKey) {
			if (!this.actor?.system.canUseMagicItems) return

			const items = this.actor.itemTypes[itemType].filter(
				(item) => !item.system.stashed && item.system.isIdentified
			)

			const actions = []
			for (const item of items) {
				// A wand holds a list of spells, a scroll holds a single one
				const entries = itemType === 'Wand'
					? item.system.spells.map((s) => ({ uuid: s.uuid, lost: s.lost || item.system.broken }))
					: [{ uuid: item.system.spellUuid, lost: false }]

				for (const entry of entries) {
					if (!entry.uuid || (this.hideLost && entry.lost)) continue
					const spell = await fromUuid(entry.uuid)
					if (!spell) continue

					// Skip spells this character is not able to cast
					const ability = await this.#getSpellAbility(spell)
					if (!ability) continue

					const bonus = await this.#getRollBonus('spell', {
						itemUuid: item.uuid,
						cast: { spellUuid: spell.uuid, ability }
					})
					actions.push(new Action(item, 'spell', {
						id: `spell-${item.id}-${spell.id}`,
						name: spell.name,
						info1: this.#getSpellBonusInfo(bonus),
						icon2: this.#getWandScrollIcon(iconKey),
						range: this.showSpellRanges ? spell.system.range : undefined,
						cssClass: entry.lost ? 'tah-shadowdark-lost' : '',
						spellUuid: spell.uuid
					}))
				}
			}
			if (actions.length === 0) return

			const groupData = {
				id: groupId,
				name: coreModule.api.Utils.i18n(groupName),
				type: 'system-derived'
			}
			this.addGroup(groupData, GROUP.spells)
			this.addActions(actions, groupData)
		}

		async #getSpellAbility(spell) {
			// The system raises an error notification for spells without a class
			if (!spell.system.class?.length) return ''
			return await this.actor.system._getSpellcastingAbility(spell.uuid, true)
		}

		#getSpellBonusInfo(bonus) {
			if (!bonus) return null
			return {
				text: bonus,
				title: game.i18n.localize('SHADOWDARK.item.effect.predefined_effect.spellCastingBonus')
			}
		}

		/**
		 * Build NPC spells
		 */
		async #buildNPCSpells() {
			const spells = this.actor?.itemTypes.Spell

			if (!spells || spells?.length === 0) return

			const spellActions = []
			for (const spell of spells) {
				if (this.hideLost && spell.system.lost) continue
				const bonus = await this.#getRollBonus('spell', {
					itemUuid: spell.uuid,
					cast: { spellUuid: spell.uuid }
				})
				spellActions.push(new Action(spell, 'npcSpell', {
					info1: this.#getSpellBonusInfo(bonus),
					cssClass: spell.system.lost ? 'tah-shadowdark-lost' : '',
					spellUuid: spell.uuid
				}))
			}
			this.addActions(spellActions, GROUP.spells)
		}

		/**
		 * Build class abilities (e.g. bard presence and ranger herbalism)
		 */
		async #buildClassAbilities() {
			const actionType = 'classAbility'
			const classAbilities = this.actor?.itemTypes['Class Ability'] ?? []
			const ungrouped = game.i18n.localize('SHADOWDARK.sheet.abilities.ungrouped.label')
			const getGroupName = (ab) => ab.system.group || ungrouped

			for (const g of new Set(classAbilities.map(getGroupName))) {
				const groupData = {
					id: g.slugify(),
					name: g,
					type: 'system'
				}

				const abilityActions = classAbilities
					.filter((ab) => getGroupName(ab) === g && !(this.hideLost && ab.system.lost))
					.map((ab) => {
						// Not every class ability is tied to a stat
						const mod = this.actor.system.abilities[ab.system.ability]?.mod
						return new Action(ab, actionType, {
							info1: (mod === undefined)
								? null
								: {
									text: coreModule.api.Utils.getModifier(mod),
									title: game.i18n.localize('SHADOWDARK.dialog.item_roll.ability_bonus')
								},
							cssClass: ab.system.lost ? 'tah-shadowdark-lost' : ''
						})
					})
				this.addGroup(groupData, GROUP.classAbilities)
				this.addActions(abilityActions, groupData)
			}
		}

		/**
		 * Build talents
		 */
		async #buildTalents() {
			// Get talents
			const talents = this.actor?.itemTypes.Talent
			// Exit if no talents exist
			if (!talents || talents?.length === 0) return

			// Get category headings
			const categories = [...new Set(talents.map(t => t.system.talentClass))]

			const actionType = 'item'

			for (const category of categories) {
				const talentArray = talents.filter(
					(t) => t.system.talentClass === category
				)
				if (!talentArray || talentArray?.length === 0) continue

				const talentTypeGroupData = {
					id: `talents_${category}`,
					name: coreModule.api.Utils.i18n(
						ACTION_TYPE[category] ?? coreModule.api.Utils.capitalize(category)
					),
					type: 'system-derived'
				}
				if (talentArray.length > 0) {
					this.addGroup(talentTypeGroupData, GROUP.talents)
					const itemActions = talentArray.map((t) => {
						return new Action(t, actionType)
					})
					this.addActions(itemActions, talentTypeGroupData)
				}
			}
		}

		/**
		 * Build inventory
		 */
		async #buildInventory() {
			const actionType = 'item'

			// The types of items shown in the inventory menu
			const itemTypes = [
				'Armor',
				'Basic',
				'Potion',
				'Scroll',
				'Wand',
				'Weapon'
			]

			const treasureTypes = ['Gem']

			const treasure = []

			for (const itemType of itemTypes) {
				const itemArray = this.actor?.itemTypes[itemType].filter(
					(item) => !item.system.stashed
				)
				if (!itemArray || itemArray?.length === 0) continue

				const items = []
				for (const item of itemArray) {
					item.system?.treasure
						? treasure.push(item)
						: items.push(item)
				}
				const itemTypeGroupData = {
					id: `inventory_${itemType.slugify()}`,
					name: coreModule.api.Utils.i18n(
						ACTION_TYPE[itemType.slugify()]
					),
					type: 'system-derived'
				}
				if (items.length > 0) {
					this.addGroup(itemTypeGroupData, GROUP.inventory)
					const itemActions = items.map((item) => {
						return new Action(item, actionType)
					})
					this.addActions(itemActions, itemTypeGroupData)
				}
			}

			for (const itemType of treasureTypes) {
				for (const item of this.actor?.itemTypes[itemType]) {
					treasure.push(item)
				}
			}
			if (!treasure || treasure?.length === 0) return
			const itemTypeGroupData = {
				id: 'inventory_treasure',
				name: coreModule.api.Utils.i18n(ACTION_TYPE.treasure),
				type: 'system-derived'
			}
			const treasureActions = treasure.map((treasure) => {
				return new Action(treasure, actionType)
			})
			this.addGroup(itemTypeGroupData, GROUP.inventory)
			this.addActions(treasureActions, itemTypeGroupData)
		}

		/**
		 * Build lights
		 */
		async #buildLight() {
			const actionType = 'light'

			const lights = []

			for (const light of this.actor?.itemTypes.Basic.filter(
				(item) => item.system.light.isSource
			)) {
				if (!light.system.light.remainingSecs) continue
				if (this.hideLantern) {
					if (getOriginalName(light) === 'Oil, Flask') {
						if (
							this.actor?.itemTypes.Basic.some(
								(item) => getOriginalName(item) === 'Lantern'
							)
						) {
							lights.push(light)
						}
					} else lights.push(light)
				} else lights.push(light)
			}

			const lightActions = await Promise.all(
				lights.map(async (light) => {
					return light.system.light.active
						? new Action(light, actionType, {
							icon2: `<i class='${ICON.flame}'></i>`,
							cssClass: 'toggle active'
						})
						: new Action(light, actionType, { cssClass: 'toggle' })
				})
			)
			this.addActions(lightActions, GROUP.light)
		}

		/**
		 * Build NPC attacks
		 */
		async #buildNPCAttacks() {
			// Get attacks
			const attacks = this.actor?.itemTypes['NPC Attack']
			const specialAttacks = this.actor?.itemTypes['NPC Special Attack']

			// Exit if no attacks exist
			if (
				!(attacks || specialAttacks) ||
				(attacks?.length === 0 && specialAttacks?.length === 0)
			) {
				return
			}

			const meleeAttackActions = []
			const rangedAttackActions = []

			// Sort attacks by type
			for (const attack of attacks) {
				const ranges = attack.system.ranges
				// Longest non-melee range of the attack, if any
				const maxRange = ['far', 'doubleNear', 'near', 'nearLine']
					.find((range) => ranges.includes(range))
				const isMelee = ranges.includes('close') || !maxRange

				const getAction = (range, icon2) => {
					const bonus = coreModule.api.Utils.getModifier(attack.system.bonuses.attackBonus)
					return new Action(attack, 'npcAttack', {
						name: coreModule.api.Utils.capitalize(attack.name),
						info1: {
							text: bonus,
							title: game.i18n.localize('SHADOWDARK.item.npc_attack_bonus')
						},
						range: this.showAttackRanges ? range : undefined,
						attackRange: range,
						icon2
					})
				}

				if (isMelee) meleeAttackActions.push(getAction('close'))
				if (maxRange) {
					// Melee attacks that can also be thrown get a 'thrown' icon
					rangedAttackActions.push(
						getAction(maxRange, isMelee ? this.#getThrownIcon() : undefined)
					)
				}
			}

			if (meleeAttackActions.length > 0) {
				const meleeGroupData = {
					id: 'melee',
					name: coreModule.api.Utils.i18n(ACTION_TYPE.melee),
					type: 'system-derived'
				}
				this.addGroup(meleeGroupData, GROUP.attacks)
				this.addActions(meleeAttackActions, meleeGroupData)
			}
			if (rangedAttackActions.length > 0) {
				const rangedGroupData = {
					id: 'ranged',
					name: coreModule.api.Utils.i18n(ACTION_TYPE.ranged),
					type: 'system-derived'
				}
				this.addGroup(rangedGroupData, GROUP.attacks)
				this.addActions(rangedAttackActions, rangedGroupData)
			}
			if (specialAttacks.length > 0) {
				const specialAttackActions = specialAttacks.map((s) => {
					return new Action(s, 'specialAttack', { name: s.name })
				})
				const specialGroupData = {
					id: 'specialAttacks',
					name: coreModule.api.Utils.i18n(ACTION_TYPE.specialAttack),
					type: 'system-derived'
				}
				this.addGroup(specialGroupData, GROUP.attacks)
				this.addActions(specialAttackActions, specialGroupData)
			}
		}

		/**
		 * Build NPC features
		 */
		async #buildNPCFeatures() {
			const features = this.actor?.itemTypes['NPC Feature']
			// Exit if no features exist
			if (!features || features?.length === 0) return

			const actionType = 'feature'

			const featureActions = await Promise.all(
				features.map(async (feature) => {
					return new Action(feature, actionType)
				})
			)
			this.addActions(featureActions, GROUP.features)
		}

		#getWandScrollIcon(itemKey) {
			const title = game.i18n.localize(`SHADOWDARK.item.${itemKey}.label`)
			const icon = ICON[itemKey]
			return this.wandScrollIcon && icon
				? `<i class='${icon}' title='${title}'></i>`
				: ''
		}

		#getThrownIcon() {
			const title = game.i18n.localize(
				'SHADOWDARK.weapon.properties.thrown'
			)
			const icon = ICON.thrown
			return `<i class='${icon}' title='${title}'></i>`
		}
	}

	function _getRangeIcon(range) {
		const key = CONFIG.SHADOWDARK.SPELL_RANGES[range] ?? CONFIG.SHADOWDARK.RANGES[range]
		const title = key ? game.i18n.localize(key) : ''
		const icon = ICON[range]
		return icon ? `<i class='${icon}' title='${title}'></i>` : ''
	}

	function getOriginalName(item) {
		return item.flags?.babele?.originalName ?? item.name
	}

	class Action {
		constructor(item, actionType, options) {
			// NOTE: The action ID must be unique across groups
			// Ex. actions in buildLight and buildAttack may reference the same item in buildInventory
			this.id = options?.id ??
				`${actionType}-${item.id}${options?.handedness ? `-${options.handedness}` : ''}`
			this.name = options?.name || item.name
			this.img = coreModule.api.Utils.getImage(item)
			this.icon1 = _getRangeIcon(options?.range)
			this.icon2 = options?.icon2
			this.cssClass = options?.cssClass
			this.system = { actionType, actionId: item.id }
			this.info1 = options?.info1
			for (const key of ['handedness', 'attackType', 'attackRange', 'spellUuid']) {
				if (options?.[key]) this.system[key] = options[key]
			}
		}
	}
})
