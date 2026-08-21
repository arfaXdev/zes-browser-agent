import { SettingsLayout } from "~/components/Layouts/SettingsOptionLayout"
import OptionLayout from "~/components/Layouts/Layout"
import { AgentApp } from "@/components/Option/Settings/agent"

const OptionAgent = () => {
  return (
    <OptionLayout>
      <SettingsLayout>
        <AgentApp />
      </SettingsLayout>
    </OptionLayout>
  )
}

export default OptionAgent
